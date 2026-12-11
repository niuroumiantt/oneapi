import { modelPackName } from './model-packs.mjs';
import { vipMetrics } from './vip-metrics.mjs';
import { vipStatementRoutes, vipMonthlySummary } from './vip-statements.mjs';
import { vipActivationProgress, qualifyingVipRecharge, rechargeFields, rechargeLedger, verifiedExceptionOrder } from './vip-recharges.mjs';
import qrcode from 'qrcode-generator';
import { vipNotificationRoutes } from './vip-notifications.mjs';
import { randomInt } from 'node:crypto';
import { OFFICIAL_MODELS } from './official-models.mjs';
import { HttpError, id, text, transaction, audit, vault, hasBusiness } from './core.mjs';
import { requireFinance, hasFinance } from './business-console.mjs';
import { commissionBps, VIP_SELF_PERCENT, VIP_ACTIVATE_MIN_CASH_FEN, promotionEligible } from './cw-ledger.mjs';
// VIP-issued promotion codes start with L; staff/company codes start with G (business-console).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const code = () => 'L' + Array.from({ length: 7 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
// VIP partners only need to know a payer exists — never ship real names or full emails/phones.
export function maskCustomerIdentity({ user_id, email, phone_last_four, phone_only } = {}) {
  const id = String(user_id || '');
  const lastFour = String(phone_last_four || '').replace(/\D/g, '').slice(-4);
  if (lastFour.length === 4) return { user_id: id, label: '****' + lastFour, hint: '手机' };
  const mail = String(email || '').trim();
  if (mail.includes('@') && !phone_only) {
    const local = mail.slice(0, mail.indexOf('@'));
    const shown = local.length <= 2 ? local.slice(0, 1) + '*' : local.slice(0, Math.min(8, local.length));
    return { user_id: id, label: shown + '@***', hint: '邮箱' };
  }
  if (id) return { user_id: id, label: '用户 · ' + id.slice(0, 8), hint: '账号' };
  return { user_id: '', label: '客户', hint: '' };
}
const optionalNote = (value, max) =>
  value == null || (typeof value === 'string' && !value.trim()) ? '' : text(value, '备注', max);
const normalizedInvite = (v) =>
  String(v || '')
    .normalize('NFKC')
    .trim()
    .toUpperCase();
// Notify the VIP's own account manager (the second approver) about a special-code request.
async function queueVipCodeRequestMail(db, cfg, mail, requestId, event) {
  if (!mail?.ready) return;
  const r = (await db.query(
    `SELECT r.*, p.public_code, p.legal_name, p.owner_subject,
            s.email AS owner_email, u.name AS requester_name
       FROM vip_code_requests r
       JOIN cw_partners p ON p.id=r.partner_id
       JOIN "user" u ON u.id=r.requested_by
       LEFT JOIN staff_members s ON s.subject=p.owner_subject AND s.status='active' AND s.role<>'pending'
      WHERE r.id=$1`, [requestId],
  )).rows[0];
  if (!r) return;
  const recipients = new Set([r.owner_email, cfg.cw?.paymentNoticeEmail]
    .map((v) => v?.trim().toLowerCase()).filter(Boolean));
  if (!recipients.size) return;
  const url = new URL('/promotion/vip.html', cfg.origin);
  url.search = new URLSearchParams({ staff: '1', partner: r.partner_id, tab: 'codes' });
  const labels = {
    submitted: '新的推广码特批申请，等待老板审批',
    boss_approved: '老板已批准特批申请，等待你做最终审批并发码',
    owner_approved: '特批申请已完成两级审批并生成推广码',
    rejected: '推广码特批申请未通过',
  };
  const lines = [
    `【VIP 推广码特批】${labels[event] || '状态更新'}`,
    `VIP：${r.legal_name || ''}（${r.public_code}）`,
    `申请人：${r.requester_name || ''}`,
    `申请说明：${r.reason}`,
    `适用模型：${r.model_ids.join('、')}`,
    `客户价格比例：${r.customer_price_percent}%`,
    r.issued_code ? `生成推广码：${r.issued_code}` : '',
    `处理入口：${url.href}`,
  ].filter(Boolean);
  for (const to of recipients) {
    try { await mail.queue({ to, subject: `semifly VIP 推广码特批：${labels[event] || '状态更新'}`, text: lines.join('\n') }); }
    catch { /* mail failures never block the request */ }
  }
}
const integer = (v, min, max, label) => {
  if (!Number.isSafeInteger(v) || v < min || v > max) throw new HttpError(400, label + '格式不正确');
  return v;
};
const month = (v) => {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(v || '')) throw new HttpError(400, '月份格式不正确');
  return v;
};
const business = (req) => {
  if (!hasBusiness(req.staff)) throw new HttpError(403, '需要商务权限');
};
const isAdmin = (staff) => staff?.role === 'platform_admin' && staff.status === 'active';
const admin = (req) => {
  if (!isAdmin(req.staff)) throw new HttpError(403, '需要管理员权限');
};
const canFollow = (staff, p) => isAdmin(staff) || p.owner_subject === staff.subject;
const financePartner = "p.status IN ('active','suspended') OR EXISTS (SELECT 1 FROM cw_payouts f WHERE f.partner_id=p.id)";
async function ownedPartner(db, pid, staff, lock = true) {
  const p = (await db.query('SELECT * FROM cw_partners WHERE id=$1' + (lock ? ' FOR UPDATE' : ' FOR SHARE'), [pid])).rows[0];
  if (!p || !canFollow(staff, p)) throw new HttpError(404, 'VIP 客户不存在或不在你的名下');
  return p;
}
function followupDate(value) {
  if (value === '' || value == null) return null;
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value))
    throw new HttpError(400, '下次联系日期格式不正确');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    throw new HttpError(400, '下次联系日期无效');
  return value;
}
const publicPartner = (p) =>
  p
    ? {
        id: p.id,
        public_code: p.public_code,
        status: p.status,
        legal_name: p.legal_name,
        bank_last4: p.bank_last4,
        bank_verified: p.bank_verified_version !== null && p.bank_verified_version === p.bank_version,
        confirmed_at: p.confirmed_at,
        activated_at: p.activated_at,
        promotion_trial_until: p.promotion_trial_until,
        created_at: p.created_at,
      }
    : null;
const eligible = `SELECT e.id,e.commission_fen,c.code_id FROM cw_commission_events e JOIN cw_commissions c ON c.order_id=e.order_id
 JOIN payment_orders o ON o.id=c.order_id JOIN cw_customer_closes x ON x.account_id=o.account_id AND x.month=to_char(e.occurred_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM')
 WHERE c.partner_id=$1 AND e.kind='used' AND e.commission_fen>0 AND NOT EXISTS(SELECT 1 FROM cw_payout_items i WHERE i.event_id=e.id AND i.released_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM payment_refunds r WHERE r.order_id=o.id AND r.status='pending')
 AND o.channel_fee_issue IS NULL AND o.channel_fee_source IN ('wechat_bill','alipay_bill')`;
async function available(db, partnerId) {
  return (
    await db.query(`SELECT coalesce(sum(z.commission_fen),0)::text AS n FROM (${eligible}) z`, [partnerId])
  ).rows[0].n;
}
async function partner(db, userId, lock = false) {
  const p = (
    await db.query('SELECT * FROM cw_partners WHERE user_id=$1' + (lock ? ' FOR UPDATE' : ''), [userId])
  ).rows[0];
  if (!p) throw new HttpError(404, '请先申请成为 VIP 合作伙伴');
  return p;
}
async function uniqueCode(db) {
  for (let i = 0; i < 20; i++) {
    const c = code();
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['cw-code:' + c]);
    if (
      !(
        await db.query(
          'SELECT 1 FROM cw_codes WHERE code=$1 UNION ALL SELECT 1 FROM cw_partners WHERE public_code=$1 UNION ALL SELECT 1 FROM discount_grants WHERE upper(promo_code)=$1 UNION ALL SELECT 1 FROM vip_task_codes WHERE code=$1 UNION ALL SELECT 1 FROM vip_invite_codes WHERE code=$1',
          [c],
        )
      ).rowCount
    )
      return c;
  }
  throw new HttpError(503, '暂时无法分配推广码，请重试');
}
/** Default VIP Program code window: prefer future contract/trial expiry, else 10 years. */
async function promotionEndsAt(db, partner) {
  const { expires_at: expiresAt } = (
    await db.query(
      `SELECT coalesce(
         greatest(
           CASE WHEN $2::timestamptz > statement_timestamp() THEN $2::timestamptz END,
           max(expires_at)
         ),
         statement_timestamp() + interval '10 years'
       ) AS expires_at
         FROM cw_contracts WHERE partner_id=$1 AND expires_at>statement_timestamp()`,
      [partner.id, partner.promotion_trial_until],
    )
  ).rows[0];
  return expiresAt;
}
function canIssuePaymentCode(p) {
  if (!['confirmed', 'active'].includes(p.status))
    throw new HttpError(409, '请先确认面试通过，再发放付款码');
}
// Check at the statement time so an issuer waiting on the partner lock sees the code just committed.
const validTaskCode = "status='active' AND starts_at<=statement_timestamp() AND (ends_at IS NULL OR ends_at>statement_timestamp())";
async function issuePaymentCode(db, req, partnerId, percent, { requestedCode = '', endsAt = null, note = '' } = {}) {
  const taskCode = requestedCode || await uniqueCode(db);
  const row = (await db.query(
    `INSERT INTO vip_task_codes(partner_id,code,customer_price_percent,created_by,ends_at,note)
     VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT(code) DO NOTHING
     RETURNING id,code,customer_price_percent,status,starts_at,ends_at`,
    [partnerId, taskCode, percent, req.staff.subject, endsAt, note],
  )).rows[0];
  if (!row) throw new HttpError(409, '付款码已存在，请生成新码');
  await audit(db, req.actor, 'cw.task_code_issued', null, row.id, {
    partner_id: partnerId, percent, code: taskCode,
  });
  return row;
}
export function cwRoutes(app, pool, requireCustomer, requireStaff, cfg, mail) {
  vipNotificationRoutes(app,pool,requireStaff);
  const box = vault(cfg.secret + ':cw-private-v1');
  const enabled = (_req, _res, next) => {
    if (!cfg.cw?.enabled) throw new HttpError(503, 'VIP 合作伙伴功能尚未开放');
    next();
  };
  app.get('/api/cw/status', (_req, res) =>
    res.json({
      enabled: !!cfg.cw?.enabled,
      code_limit: 50,
      base_percent: 40,
      self_percent: 50,
      activate_min_cash_fen: VIP_ACTIVATE_MIN_CASH_FEN,
    }),
  );
  app.get('/api/cw/offers/:code', enabled, async (req, res) => {
    const code = String(req.params.code).normalize('NFKC').trim().toUpperCase();
    // Task code: a VIP's own self-purchase discount. The quote path enforces self-use;
    // here we only surface the discount ratio so the top-up form can switch to "pay amount" mode.
    const task = (
      await pool.query(
        `SELECT t.code,t.customer_price_percent FROM vip_task_codes t JOIN cw_partners p ON p.id=t.partner_id WHERE t.code=$1 AND t.status='active' AND p.status IN ('confirmed','active') AND t.starts_at<=now() AND (t.ends_at IS NULL OR t.ends_at>now())`,
        [code],
      )
    ).rows[0];
    if (task) return res.json({ ...task, kind: 'task' });
    const r = (
      await pool.query(
        `SELECT c.code,c.customer_price_percent,c.model_id,c.model_price_bps FROM cw_codes c JOIN cw_partners p ON p.id=c.partner_id WHERE c.code=$1 AND c.status='active' AND p.status='active' AND c.starts_at<=now() AND c.ends_at>now() AND ${promotionEligible('c.is_self_code')}`,
        [code],
      )
    ).rows[0];
    if (!r) {
      const direct=(await pool.query("SELECT promo_code AS code,customer_price_percent FROM discount_grants WHERE business_line='direct' AND upper(promo_code)=$1 AND status='active' AND starts_at<=now() AND ends_at>now()",[code])).rows[0];
      if(direct)return res.json({...direct,kind:'direct'});
      throw new HttpError(404, '推广码未生效');
    }
    res.json({ ...r, kind: 'referral' });
  });
  app.post('/api/cw/apply', requireCustomer, enabled, async (req, res) => {
    const b = req.body || {},
      name = text(b.legal_name, '姓名', 60),
      contact = text(b.contact, '联系方式', 160);
    if (b.consent_version !== 'cw-privacy-v1') throw new HttpError(400, '请阅读并同意推广合作资料处理说明');
    const inviteCode = normalizedInvite(b.invite_code);
    const p = await transaction(pool, async (db) => {
      await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [req.customer.id]);
      const existing = (await db.query('SELECT * FROM cw_partners WHERE user_id=$1', [req.customer.id]))
        .rows[0];
      if (existing) return existing;
      // Invite code is mandatory to join the VIP program.
      const invite = (
        await db.query(
          `SELECT i.id,i.max_uses,i.used_count,s.subject AS owner_subject,s.name AS owner_name
             FROM vip_invite_codes i LEFT JOIN staff_members s ON s.subject=i.created_by AND s.status='active' AND s.role<>'pending'
            WHERE i.code=$1 AND i.status=$2 FOR UPDATE OF i`,
          [inviteCode, 'active'],
        )
      ).rows[0];
      if (!invite) throw new HttpError(400, '邀请码无效或已停用');
      if (invite.max_uses !== null && invite.used_count >= invite.max_uses) throw new HttpError(400, '邀请码使用次数已达上限');
      await db.query('UPDATE vip_invite_codes SET used_count=used_count+1 WHERE id=$1', [invite.id]);
      let invited = null;
      if (b.invite) {
        invited = (
          await db.query("SELECT id FROM cw_partners WHERE public_code=$1 AND status='active'", [
            String(b.invite).trim().toUpperCase(),
          ])
        ).rows[0];
        if (!invited) throw new HttpError(400, '邀请编号无效');
      }
      const row = (
        await db.query(
          `INSERT INTO cw_partners(user_id,public_code,invited_by,legal_name,contact_cipher,consent_version,invite_code_id,owner_subject)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [
            req.customer.id,
            await uniqueCode(db),
            invited?.id || null,
            name,
            box.seal({ contact }),
            b.consent_version,
            invite.id,
            invite.owner_subject,
          ],
        )
      ).rows[0];
      await audit(db, req.actor, 'cw.applied', null, row.id, {
        invited_by: invited?.id || null,
        invite_code: inviteCode,
      });
      return row;
    });
    res.status(201).json({ partner: publicPartner(p) });
  });
  vipStatementRoutes(app,pool,requireCustomer,enabled);
  app.get('/api/cw/me', requireCustomer, enabled, async (req, res) => {
    const p = (await pool.query('SELECT * FROM cw_partners WHERE user_id=$1', [req.customer.id])).rows[0];
    if (!p) return res.json({ partner: null });
    // A single statement keeps each code's disjoint stages on the same ledger snapshot.
    const codes = (await pool.query(`WITH earnings AS (
      SELECT code_id,sum(cash_fen) paid_fen,sum(used_cash_fen) used_fen,
        sum(expected_fen) expected_fen,sum(unlocked_fen) unlocked_fen
      FROM cw_commissions WHERE partner_id=$1 GROUP BY code_id
    ), monthly AS (
      SELECT c.code_id,coalesce(sum(e.cash_fen) FILTER(WHERE e.kind='paid'),0) paid_fen,
        coalesce(sum(e.cash_fen) FILTER(WHERE e.kind='used'),0) used_fen
      FROM cw_commissions c JOIN cw_commission_events e ON e.order_id=c.order_id
      WHERE c.partner_id=$1 AND e.occurred_at >= date_trunc('month',now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'
      AND e.occurred_at < (date_trunc('month',now() AT TIME ZONE 'Asia/Shanghai')+interval '1 month') AT TIME ZONE 'Asia/Shanghai'
      GROUP BY c.code_id
    ), ready AS (
      SELECT code_id,sum(commission_fen) available_fen FROM (${eligible}) z GROUP BY code_id
    ), reserved AS (
      SELECT c.code_id,
        sum(e.commission_fen) FILTER (WHERE p.status IN ('requested','approved')) payout_pending_fen,
        sum(e.commission_fen) FILTER (WHERE p.status='paid') paid_out_fen
      FROM cw_commissions c JOIN cw_commission_events e ON e.order_id=c.order_id
      JOIN cw_payout_items i ON i.event_id=e.id AND i.released_at IS NULL
      JOIN cw_payouts p ON p.id=i.payout_id
      WHERE c.partner_id=$1 AND e.kind='used' GROUP BY c.code_id
    ), refunds AS (
      SELECT c.code_id,sum(e.cash_fen) refunded_fen FROM cw_commissions c
      JOIN cw_commission_events e ON e.order_id=c.order_id AND e.kind='refund'
      WHERE c.partner_id=$1 GROUP BY c.code_id
    ), payers AS (
      SELECT o.discount_snapshot->'cw'->>'code_id' AS code_id,count(DISTINCT o.created_by)::int AS payer_count
      FROM payment_orders o
      WHERE o.status='paid' AND o.discount_snapshot->'cw'->>'code_id' IS NOT NULL
      GROUP BY 1
    ) SELECT k.id,k.code,k.name,k.status,k.customer_price_percent,k.commission_bps,k.is_self_code,k.starts_at,k.ends_at,k.model_id,k.model_price_bps,
      coalesce(e.paid_fen,0)::text paid_fen,coalesce(e.used_fen,0)::text used_fen,
      coalesce(e.expected_fen,0)::text expected_fen,coalesce(e.unlocked_fen,0)::text unlocked_fen,
      coalesce(a.available_fen,0)::text available_fen,coalesce(r.payout_pending_fen,0)::text payout_pending_fen,
      coalesce(r.paid_out_fen,0)::text paid_out_fen,coalesce(f.refunded_fen,0)::text refunded_fen,
      coalesce(m.paid_fen,0)::text month_paid_fen,coalesce(m.used_fen,0)::text month_used_fen,
      coalesce(payers.payer_count,0) AS payer_count
    FROM cw_codes k LEFT JOIN earnings e ON e.code_id=k.id LEFT JOIN ready a ON a.code_id=k.id
      LEFT JOIN reserved r ON r.code_id=k.id LEFT JOIN refunds f ON f.code_id=k.id LEFT JOIN monthly m ON m.code_id=k.id
      LEFT JOIN payers ON payers.code_id=k.id::text
    WHERE k.partner_id=$1 ORDER BY k.is_self_code DESC,k.created_at`, [p.id])).rows;
    for (const code of codes) {
      if (code.model_id) code.model_name = modelPackName(code.model_id);
      code.net_paid_fen = (BigInt(code.paid_fen) - BigInt(code.refunded_fen)).toString();
    }
    const referralCodes = codes.filter((code) => !code.is_self_code);
    const effort = {
      generated: referralCodes.length,
      used: referralCodes.filter((code) => BigInt(code.paid_fen) > 0n).length,
    };
    const totals = Object.fromEntries(
      ['paid_fen','used_fen','expected_fen','unlocked_fen','available_fen','payout_pending_fen','paid_out_fen','refunded_fen']
        .map(key => [key, codes.reduce((sum, code) => sum + BigInt(code[key]), 0n).toString()]),
    );
    totals.net_paid_fen = (BigInt(totals.paid_fen) - BigInt(totals.refunded_fen)).toString();
    const contracts = (
      await pool.query(
        'SELECT template_version,document_sha256,expires_at,verified_at FROM cw_contracts WHERE partner_id=$1 ORDER BY verified_at DESC',
        [p.id],
      )
    ).rows;
    const payouts = (
      await pool.query(
        'SELECT id,gross_fen::text,withholding_fen::text,status,bank_last4,created_at,paid_at FROM cw_payouts WHERE partner_id=$1 ORDER BY created_at DESC LIMIT 100',
        [p.id],
      )
    ).rows;
    const invited = (
      await pool.query(
        'SELECT public_code,status,created_at FROM cw_partners WHERE invited_by=$1 ORDER BY created_at DESC LIMIT 100',
        [p.id],
      )
    ).rows;
    const taskCodes = (
      await pool.query(
        "SELECT id,code,customer_price_percent,status,starts_at,ends_at,note,(status='active' AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now())) AS usable FROM vip_task_codes WHERE partner_id=$1 ORDER BY created_at DESC LIMIT 50",
        [p.id],
      )
    ).rows;
    const recharges=(await pool.query(`SELECT ${rechargeFields} FROM cw_partners p JOIN billing_accounts a ON a.owner_id=p.user_id
      JOIN payment_orders o ON o.account_id=a.id ${rechargeLedger} WHERE p.id=$1 ORDER BY o.created_at DESC LIMIT 100`,[p.id])).rows;
    const owner=(await pool.query('SELECT s.name FROM staff_members s WHERE s.subject=$1',[p.owner_subject])).rows[0];
    const feedback=(await pool.query("SELECT detail->>'customer_feedback' AS reason FROM audit_events WHERE action='cw.status_changed' AND subject_id=$1 AND detail->>'status'=$2 ORDER BY created_at DESC LIMIT 1",[p.id,p.status])).rows[0];
    res.set('Cache-Control','no-store').json({
      feedback:feedback?.reason||null,
      owner_name:owner?.name||null,recharges,activation_progress:await vipActivationProgress(pool,p.id),activate_min_cash_fen:VIP_ACTIVATE_MIN_CASH_FEN,
      partner: publicPartner(p),
      totals,
      effort,
      activity: await vipMetrics(pool,p.id,p.user_id),
      available_models: (saleModels.length ? saleModels : OFFICIAL_MODELS.map(m=>m.id))
        .map(mid=>({id:mid,name:OFFICIAL_MODELS.find(m=>m.id===mid)?.name||mid})),
      monthly: await vipMonthlySummary(pool,p.id),
      codes,
      code_requests: (await pool.query(
        `SELECT r.*, c.code AS issued_code, boss.name AS boss_name, owner.name AS owner_name
           FROM vip_code_requests r
           LEFT JOIN cw_codes c ON c.id=r.issued_code_id
           LEFT JOIN staff_members boss ON boss.subject=r.boss_by
           LEFT JOIN staff_members owner ON owner.subject=r.owner_by
          WHERE r.partner_id=$1 ORDER BY r.created_at DESC LIMIT 50`, [p.id],
      )).rows,
      contracts,
      payouts,
      invited,
      task_codes: taskCodes.filter(code=>code.usable),
      task_code_history: taskCodes,
    });
  });
  app.get('/api/cw/events', requireCustomer, enabled, async (req, res) => {
    const p = await partner(pool, req.customer.id),
      offset = integer(Number(req.query.offset || 0), 0, 100000, '页码'),
      codeId = req.query.code_id ? id(req.query.code_id) : null;
    // No customer identifier, order number, email, API key or prompt leaves this endpoint.
    const rows = (
      await pool.query(
        `SELECT e.id,e.kind,e.occurred_at,e.cash_fen::text,e.commission_fen::text,c.public_reference,k.code,k.name
   FROM cw_commission_events e JOIN cw_commissions c ON c.order_id=e.order_id JOIN cw_codes k ON k.id=c.code_id
   WHERE c.partner_id=$1 AND ($2::uuid IS NULL OR c.code_id=$2) ORDER BY e.occurred_at DESC,e.id DESC LIMIT 51 OFFSET $3`,
        [p.id, codeId, offset],
      )
    ).rows;
    res.json({ events: rows.slice(0, 50), has_more: rows.length > 50 });
  });
  // A single promo code: who paid, what was really kept after refunds, and how the credit was used.
  app.get('/api/cw/codes/:code/detail', requireCustomer, enabled, async (req, res) => {
    const p = await partner(pool, req.customer.id), codeId = id(req.params.code);
    const summary = (await pool.query(`SELECT k.*,coalesce(c.expected_fen,0)::text expected_fen,
      coalesce(c.unlocked_fen,0)::text unlocked_fen,coalesce(c.used_fen,0)::text used_fen,
      coalesce(pay.paid_fen,0)::text paid_fen,coalesce(pay.refunded_fen,0)::text refunded_fen
      FROM cw_codes k
      LEFT JOIN (SELECT code_id,sum(used_cash_fen) used_fen,sum(expected_fen) expected_fen,
        sum(unlocked_fen) unlocked_fen FROM cw_commissions WHERE code_id=$1 GROUP BY code_id) c ON c.code_id=k.id
      LEFT JOIN (SELECT o.discount_snapshot->'cw'->>'code_id' AS code_id,sum(o.amount_fen) paid_fen,
        sum(coalesce(r.refund_fen,0)) refunded_fen FROM payment_orders o
        LEFT JOIN LATERAL (SELECT sum(coalesce(x.gross_fen,x.amount_fen)) refund_fen FROM payment_refunds x
          WHERE x.order_id=o.id AND x.status='succeeded') r ON true
        WHERE o.status='paid' AND o.discount_snapshot->'cw'->>'code_id' IS NOT NULL GROUP BY 1) pay ON pay.code_id=k.id::text
      WHERE k.id=$1 AND k.partner_id=$2`,[codeId,p.id])).rows[0];
    if (!summary) throw new HttpError(404, '促销码不存在或不属于当前 VIP');
    const payments = (await pool.query(`SELECT o.amount_fen::text,o.refunded_fen::text,
      (o.amount_fen-o.refunded_fen)::text AS net_fen,o.paid_at,
      coalesce(u.id::text,o.created_by::text) AS user_id,coalesce(u.email,'') AS email,
      coalesce(u."phoneOnly",false) AS phone_only,coalesce(p.last_four,'') AS phone_last_four
      FROM payment_orders o JOIN billing_accounts a ON a.id=o.account_id
      LEFT JOIN "user" u ON u.id=o.created_by
      LEFT JOIN customer_sms_phones p ON p.user_id=u.id
      WHERE o.discount_snapshot->'cw'->>'code_id'=$1::text AND o.status='paid'
      ORDER BY o.paid_at DESC,o.id DESC LIMIT 50`,[codeId])).rows;
    // Keep funding_label as a plain CASE — LATERAL + string_agg over outer columns fails on Postgres.
    const usage = (await pool.query(`SELECT c.created_at,c.model_id,c.input_tokens::text,c.output_tokens::text,
      cc.face_fen::text,cc.cash_fen::text,
      CASE
        WHEN o.discount_snapshot->>'vip_default'='true' THEN 'VIP 折扣'
        WHEN nullif(o.discount_snapshot->>'task_code','') IS NOT NULL THEN 'VIP 折扣码'
        WHEN nullif(o.discount_snapshot->>'promo_code','') IS NOT NULL THEN upper(o.discount_snapshot->>'promo_code')
        ELSE '官价' END AS funding_label,
      o.out_trade_no
      FROM payment_orders o JOIN credit_packs pk ON pk.source_kind='payment' AND pk.source_id=o.id
      JOIN credit_consumptions cc ON cc.pack_id=pk.id JOIN customer_calls c ON c.id=cc.call_id
      WHERE o.discount_snapshot->'cw'->>'code_id'=$1::text AND o.status='paid'
      ORDER BY c.created_at DESC,c.id DESC LIMIT 100`,[codeId])).rows;
    // Independent paying customers under this code — recharge and consumption per user, no Key counts.
    const users = (await pool.query(`SELECT coalesce(u.id::text,o.created_by::text) AS user_id,
      coalesce(u.email,'') AS email,coalesce(u."phoneOnly",false) AS phone_only,
      coalesce(p.last_four,'') AS phone_last_four,
      sum(o.amount_fen)::text AS paid_fen,sum(o.refunded_fen)::text AS refunded_fen,
      (sum(o.amount_fen)-sum(o.refunded_fen))::text AS net_fen,
      coalesce(sum(used.cash_fen),0)::text AS used_fen
      FROM payment_orders o
      LEFT JOIN "user" u ON u.id=o.created_by
      LEFT JOIN customer_sms_phones p ON p.user_id=u.id
      LEFT JOIN LATERAL (
        SELECT sum(cc.cash_fen) AS cash_fen FROM credit_packs pk
        JOIN credit_consumptions cc ON cc.pack_id=pk.id
        WHERE pk.source_kind='payment' AND pk.source_id=o.id
      ) used ON true
      WHERE o.discount_snapshot->'cw'->>'code_id'=$1::text AND o.status='paid'
      GROUP BY 1,2,3,4
      ORDER BY sum(o.amount_fen)-sum(o.refunded_fen) DESC, min(o.paid_at) DESC
      LIMIT 100`,[codeId])).rows;
    res.set('Cache-Control','no-store').json({
      code:summary,
      totals:{...summary,net_paid_fen:(BigInt(summary.paid_fen)-BigInt(summary.refunded_fen)).toString()},
      payments:payments.map(({amount_fen,refunded_fen,net_fen,paid_at,...identity})=>({
        amount_fen,refunded_fen,net_fen,paid_at,...maskCustomerIdentity(identity),
      })),
      usage,
      users:users.map(({paid_fen,refunded_fen,net_fen,used_fen,...identity})=>({
        paid_fen,refunded_fen,net_fen,used_fen,...maskCustomerIdentity(identity),
      })),
    });
  });
  const saleModels = cfg.customerPaid?.enabled ? cfg.customerPaid.models : [];
  app.post('/api/cw/codes', requireCustomer, enabled, async (req, res) => {
    const b = req.body || {};
    // One-click only: the system issues an eight-letter, all-models code at the default
    // discount. Model-specific promo codes/packs were retired by owner decision 2026-12-01.
    if (b.model_id || b.model_price_bps) throw new HttpError(409, '模型专属优惠已停用，请使用全模型通用推广码');
    const name =
      b.name == null || (typeof b.name === 'string' && !b.name.trim())
        ? '通用推广码'
        : text(b.name, '促销码名称', 40);
    // Preserve the legacy percent column for old readers. Special discounts go through approval.
    const percent = 50;
    const c = await transaction(pool, async (db) => {
      const p = await partner(db, req.customer.id, true);
      if (p.status !== 'active') throw new HttpError(403, '请先开通正式 VIP');
      const expiresAt = await promotionEndsAt(db, p);
      if (
        Number((await db.query('SELECT count(*) FROM cw_codes WHERE partner_id=$1', [p.id])).rows[0].count) >=
        50
      )
        throw new HttpError(409, '每名 VIP 最多 50 个推广码，停用码也保留在记录中');
      const r = (
        await db.query(
          `INSERT INTO cw_codes(partner_id,code,name,customer_price_percent,commission_bps,status,starts_at,ends_at,model_id,model_price_bps)
           VALUES($1,$2,$3,$4,$5,'active',statement_timestamp(),$6,NULL,NULL)
           RETURNING id,code,name,status,customer_price_percent,commission_bps,starts_at,ends_at,model_id,model_price_bps`,
          [p.id, await uniqueCode(db), name, percent, commissionBps(percent), expiresAt],
        )
      ).rows[0];
      await audit(db, req.actor, 'cw.code_created', null, r.id, {
        partner_id: p.id, percent, commission_bps: r.commission_bps,
      });
      return r;
    });
    res.status(201).json(c);
  });
  // Rename is VIP-only bookkeeping: customers still enter the eight-letter code at checkout.
  app.post('/api/cw/codes/:code/name', requireCustomer, enabled, async (req, res) => {
    const codeId = id(req.params.code),
      name = text(req.body?.name, '促销码名称', 40);
    const updated = await transaction(pool, async (db) => {
      const p = await partner(db, req.customer.id, true);
      const row = (
        await db.query(
          `UPDATE cw_codes SET name=$3 WHERE id=$1 AND partner_id=$2
           RETURNING id,code,name,status,customer_price_percent,commission_bps,starts_at,ends_at,model_id,model_price_bps`,
          [codeId, p.id, name],
        )
      ).rows[0];
      if (!row) throw new HttpError(404, '促销码不存在或不属于当前 VIP');
      await audit(db, req.actor, 'cw.code_renamed', null, row.id, { name });
      return row;
    });
    res.json(updated);
  });
  // A VIP asks for a special code (custom models / discount). No code is issued until
  // the boss approves and then the VIP's own account manager approves. Submission emails
  // the account manager, who owns the second approval.
  app.post('/api/cw/code-requests', requireCustomer, enabled, async (req, res) => {
    const b = req.body || {},
      reason = text(b.reason, '申请说明', 500);
    if (reason.length < 5) throw new HttpError(400, '请写清楚特批说明（至少 5 个字）');
    // Special approval is for a one-off all-model discount only. Model-specific codes were retired.
    const modelIds = [];
    const percent = integer(b.customer_price_percent ?? 50, 1, 99, '客户价格比例');
    const created = await transaction(pool, async (db) => {
      const p = await partner(db, req.customer.id, true);
      if (p.status !== 'active') throw new HttpError(403, '请先开通正式 VIP');
      const pending = Number((await db.query(
        "SELECT count(*)::int AS n FROM vip_code_requests WHERE partner_id=$1 AND status IN ('pending_boss','pending_owner')",
        [p.id],
      )).rows[0].n);
      if (pending >= 5) throw new HttpError(409, '最多同时保留 5 笔待审批的特批申请');
      const r = (await db.query(
        `INSERT INTO vip_code_requests(partner_id,reason,model_ids,customer_price_percent,requested_by)
         VALUES($1,$2,$3,$4,$5) RETURNING *`,
        [p.id, reason, modelIds, percent, req.customer.id],
      )).rows[0];
      await audit(db, req.actor, 'cw.code_requested', null, r.id, {
        partner_id: p.id, percent, model_ids: modelIds,
      });
      await queueVipCodeRequestMail(db, cfg, mail, r.id, 'submitted');
      return r;
    });
    res.status(201).json(created);
  });
  app.get('/api/cw/code-requests', requireCustomer, enabled, async (req, res) => {
    const p = await partner(pool, req.customer.id);
    const rows = (await pool.query(
      `SELECT r.*, c.code AS issued_code, boss.name AS boss_name, owner.name AS owner_name
         FROM vip_code_requests r
         LEFT JOIN cw_codes c ON c.id=r.issued_code_id
         LEFT JOIN staff_members boss ON boss.subject=r.boss_by
         LEFT JOIN staff_members owner ON owner.subject=r.owner_by
        WHERE r.partner_id=$1 ORDER BY r.created_at DESC LIMIT 50`, [p.id],
    )).rows;
    res.json({ requests: rows });
  });
  app.get('/api/cw/codes/:code/qr', requireCustomer, enabled, async (req, res) => {
    const p = await partner(pool, req.customer.id),
      c = (
        await pool.query('SELECT code FROM cw_codes WHERE id=$1 AND partner_id=$2', [
          id(req.params.code),
          p.id,
        ])
      ).rows[0];
    if (!c) throw new HttpError(404, '推广码不存在');
    const q = qrcode(0, 'M');
    q.addData(cfg.origin + '/?cw=' + c.code + '#billing/personal');
    q.make();
    res.type('image/svg+xml').send(q.createSvgTag({ cellSize: 4, margin: 4, scalable: true }));
  });
  app.post('/api/cw/bank', requireCustomer, enabled, async (req, res) => {
    const b = req.body || {},
      holder = text(b.holder, '收款人', 60),
      bank = text(b.bank, '开户银行', 120),
      number = text(b.number, '银行卡号', 32).replace(/\s/g, '');
    if (!/^\d{12,32}$/.test(number) || b.consent_version !== 'cw-bank-v1')
      throw new HttpError(400, '请填写正确银行卡号并同意收款资料处理说明');
    await transaction(pool, async (db) => {
      const p = await partner(db, req.customer.id, true);
      if (holder !== p.legal_name) throw new HttpError(400, '请使用本人实名银行卡');
      if (
        (
          await db.query(
            "SELECT 1 FROM cw_payouts WHERE partner_id=$1 AND status IN ('requested','approved')",
            [p.id],
          )
        ).rowCount
      )
        throw new HttpError(409, '存在处理中提现，暂不能更换银行卡');
      await db.query(
        'UPDATE cw_partners SET bank_cipher=$2,bank_last4=$3,bank_version=bank_version+1,bank_verified_version=NULL WHERE id=$1',
        [p.id, box.seal({ holder, bank, number }), number.slice(-4)],
      );
      await audit(db, req.actor, 'cw.bank_changed', null, p.id, {
        consent_version: 'cw-bank-v1',
        bank_version: p.bank_version + 1,
      });
    });
    res.json({ ok: true });
  });
  app.post('/api/cw/payouts', requireCustomer, enabled, async (req, res) => {
    const key = id(req.body?.request_key);
    const payout = await transaction(pool, async (db) => {
      const p = await partner(db, req.customer.id, true);
      const old = (
        await db.query(
          'SELECT id,status,gross_fen::text FROM cw_payouts WHERE partner_id=$1 AND request_key=$2',
          [p.id, key],
        )
      ).rows[0];
      if (old) return old;
      if (p.status !== 'active' || !p.bank_cipher || p.bank_verified_version !== p.bank_version)
        throw new HttpError(409, '合作资格和本人收款账户须审核通过');
      const events = (await db.query(eligible, [p.id])).rows,
        gross = events.reduce((n, e) => n + BigInt(e.commission_fen), 0n);
      if (gross <= 0n) throw new HttpError(409, '暂无可提现佣金，请等待客户月结确认');
      const r = (
        await db.query(
          'INSERT INTO cw_payouts(partner_id,request_key,gross_fen,bank_version,bank_cipher,bank_last4) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,status,gross_fen::text',
          [p.id, key, gross.toString(), p.bank_version, p.bank_cipher, p.bank_last4],
        )
      ).rows[0];
      await db.query('INSERT INTO cw_payout_items(event_id,payout_id) SELECT unnest($1::uuid[]),$2', [
        events.map((e) => e.id),
        r.id,
      ]);
      await audit(db, req.actor, 'cw.payout_requested', null, r.id, { gross_fen: gross.toString() });
      return r;
    });
    res.status(201).json(payout);
  });
  // Retired 2026-12-01: model-specific promo packs and discounts are no longer sold.
  // The endpoints stay to fail fast for stale clients; historical orders remain queryable.
  app.get('/api/staff/cw/model-pack-offers', requireStaff, async (req) => {
    admin(req);
    throw new HttpError(409, '模型专属优惠已停用，请使用全模型通用折扣码');
  });
  app.post('/api/staff/cw/model-pack-offers', requireStaff, async (req) => {
    admin(req);
    throw new HttpError(409, '模型专属优惠已停用，请使用全模型通用折扣码');
  });
  app.get('/api/staff/cw', requireStaff, async (req, res) => {
    business(req);
    const administrator = isAdmin(req.staff), finance = hasFinance(req.staff);
    const [partners, invites, owners] = await Promise.all([
      pool.query(
        `SELECT p.id,p.public_code,p.legal_name,p.status,p.created_at,p.owner_subject,s.name AS owner_name,
                CASE WHEN $1 OR p.owner_subject=$2 THEN i.code END AS invite_code,
                CASE WHEN $1 OR p.owner_subject=$2 THEN to_char(p.next_contact_on,'YYYY-MM-DD') END AS next_contact_on,
                ($1 OR p.owner_subject=$2) AND EXISTS (
                  SELECT 1 FROM vip_payment_discount_requests r WHERE r.partner_id=p.id AND r.status='pending'
                ) AS discount_pending,
                ($1 OR p.owner_subject=$2) AND EXISTS (
                  SELECT 1 FROM vip_activation_exceptions e WHERE e.partner_id=p.id AND e.status='pending'
                ) AS activation_exception_pending,
                $1 OR p.owner_subject IS NOT DISTINCT FROM $2 AS can_follow,
                CASE WHEN ($1 OR p.owner_subject=$2) AND NOT u."phoneOnly" THEN u.email END AS email
           FROM cw_partners p JOIN "user" u ON u.id=p.user_id
           LEFT JOIN vip_invite_codes i ON i.id=p.invite_code_id
           LEFT JOIN staff_members s ON s.subject=p.owner_subject
          WHERE $1 OR p.owner_subject=$2 OR ($3 AND (${financePartner}))
          ORDER BY activation_exception_pending DESC NULLS LAST,discount_pending DESC NULLS LAST,(p.status IN ('pending','confirmed')) DESC,p.next_contact_on ASC NULLS LAST,p.created_at DESC
          LIMIT 500`, [administrator, req.staff.subject, finance],
      ),
      pool.query(
        `SELECT i.id,i.code,i.max_uses,i.used_count,i.status,i.note,i.created_by,i.created_at,s.name AS creator_name
           FROM vip_invite_codes i JOIN staff_members s ON s.subject=i.created_by
          WHERE $1 OR i.created_by=$2 ORDER BY i.created_at DESC LIMIT 200`, [administrator, req.staff.subject],
      ),
      administrator
        ? pool.query("SELECT subject,name,email FROM staff_members WHERE status='active' AND role<>'pending' ORDER BY name,subject")
        : { rows: [] },
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({
      enabled: !!cfg.cw?.enabled, partners: partners.rows, invite_codes: invites.rows,
      owners: owners.rows, administrator, finance,
    });
  });

  // One click makes a code: it is generated here, can be used any number of times and carries no note.
  // A custom code or a limit is still accepted by the API for existing scripts, but no page asks for them.
  const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const generatedInvite = () => Array.from({ length: 8 }, () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)]).join('');
  app.post('/api/staff/cw/invite-codes', requireStaff, async (req, res) => {
    business(req);
    const b = req.body || {};
    const custom = b.code !== undefined && b.code !== null && String(b.code).trim() !== '';
    const maxUses = b.max_uses === undefined || b.max_uses === null || b.max_uses === '' ? null : integer(b.max_uses, 1, 100000, '使用次数上限');
    const note = optionalNote(b.note, 200);
    for (let attempt = 0; attempt < 8; attempt++) {
      const inviteCode = custom ? normalizedInvite(b.code) : generatedInvite();
      if (!/^[A-Z0-9_-]{2,32}$/.test(inviteCode)) throw new HttpError(400, '邀请码格式不正确');
      const row = await transaction(pool, async (db) => {
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['cw-code:'+inviteCode]);
        if((await db.query('SELECT 1 FROM discount_grants WHERE upper(promo_code)=$1 UNION ALL SELECT 1 FROM cw_codes WHERE code=$1 UNION ALL SELECT 1 FROM cw_partners WHERE public_code=$1 UNION ALL SELECT 1 FROM vip_task_codes WHERE code=$1',[inviteCode])).rowCount)return null;
        const created = (
          await db.query(
            `INSERT INTO vip_invite_codes(code,max_uses,note,created_by) VALUES($1,$2,$3,$4)
             ON CONFLICT(code) DO NOTHING RETURNING id,code,max_uses,used_count,status,note,created_at`,
            [inviteCode, maxUses, note, req.staff.subject],
          )
        ).rows[0] || null;
        if (created) await audit(db, req.actor, 'cw.invite_code_created', null, created.id, { code: inviteCode, max_uses: maxUses });
        return created;
      });
      if (row) return res.status(201).json(row);
      if (custom) throw new HttpError(409, '该邀请码已存在');
    }
    throw new HttpError(503, '暂时无法生成邀请码，请再点一次');
  });

  app.post('/api/staff/cw/invite-codes/:code/status', requireStaff, async (req, res) => {
    business(req);
    const state = req.body?.status;
    if (!['active', 'disabled'].includes(state)) throw new HttpError(400, '状态不正确');
    await transaction(pool, async (db) => {
      const r = await db.query(
        'UPDATE vip_invite_codes SET status=$2 WHERE code=$1 AND ($3 OR created_by=$4) RETURNING id',
        [normalizedInvite(req.params.code), state, isAdmin(req.staff), req.staff.subject],
      );
      if (!r.rowCount) throw new HttpError(404, '邀请码不存在');
      await audit(db, req.actor, 'cw.invite_code_status', null, r.rows[0].id, { status: state });
    });
    res.json({ ok: true });
  });
  app.post('/api/staff/cw/:partner/owner', requireStaff, async (req, res) => {
    admin(req);
    const pid = id(req.params.partner);
    const owner = req.body?.owner_subject === '' || req.body?.owner_subject === null
      ? null : text(req.body?.owner_subject, '负责销售', 120);
    await transaction(pool, async (db) => {
      await ownedPartner(db, pid, req.staff);
      if (owner && !(await db.query(
        "SELECT 1 FROM staff_members WHERE subject=$1 AND status='active' AND role<>'pending'", [owner],
      )).rowCount) throw new HttpError(400, '负责人必须是有商务权限的在职员工');
      await db.query('UPDATE cw_partners SET owner_subject=$2 WHERE id=$1', [pid, owner]);
      await audit(db, req.actor, 'cw.owner_changed', null, pid, { owner_subject: owner });
    });
    res.json({ ok: true });
  });

  app.post('/api/staff/cw/:partner/followups', requireStaff, async (req, res) => {
    business(req);
    const pid = id(req.params.partner);
    const body = text(req.body?.body, '跟进记录', 2000);
    const next = followupDate(req.body?.next_contact_on);
    await transaction(pool, async (db) => {
      await ownedPartner(db, pid, req.staff);
      const note = (await db.query(
        'INSERT INTO cw_sales_followups(partner_id,created_by,body,next_contact_on) VALUES($1,$2,$3,$4) RETURNING id',
        [pid, req.staff.subject, body, next],
      )).rows[0];
      await db.query('UPDATE cw_partners SET next_contact_on=$2 WHERE id=$1', [pid, next]);
      await audit(db, req.actor, 'cw.followup_added', null, pid, { followup_id: note.id, next_contact_on: next });
    });
    res.status(201).json({ ok: true });
  });

  app.get('/api/staff/cw/order-lookup', requireStaff, async (req, res) => {
    business(req);
    const number = text(req.query.out_trade_no, '商户订单号', 64);
    const order = (await pool.query(
      `SELECT ${rechargeFields},p.id AS partner_id,p.public_code,
              coalesce(p.legal_name,g.name,u.name) AS account_name,
              CASE WHEN a.organization_id IS NULL THEN 'personal' ELSE 'organization' END AS account_kind
         FROM payment_orders o JOIN billing_accounts a ON a.id=o.account_id
         LEFT JOIN cw_partners p ON p.user_id=a.owner_id
         LEFT JOIN "user" u ON u.id=a.owner_id LEFT JOIN organizations g ON g.id=a.organization_id
         ${rechargeLedger}
        WHERE o.out_trade_no=$1 AND ($2 OR p.owner_subject=$3)`,
      [number, isAdmin(req.staff), req.staff.subject],
    )).rows[0];
    if (!order) throw new HttpError(404, '未找到该订单，或该客户不在你的管理范围内');
    res.set('Cache-Control', 'no-store');
    res.json({ order });
  });

  app.get('/api/staff/cw/:partner', requireStaff, async (req, res) => {
    business(req);
    const pid = id(req.params.partner), finance = hasFinance(req.staff);
    const orderNumber = req.query.order === undefined ? null : text(req.query.order, '商户订单号', 64);
    const detail = await transaction(pool, async (db) => {
      const p = (await db.query(
        `SELECT p.*,EXISTS(SELECT 1 FROM cw_contracts k WHERE k.partner_id=p.id AND k.expires_at>now()) AS contract_current,i.code AS invite_code,s.name AS owner_name,to_char(p.next_contact_on,'YYYY-MM-DD') AS contact_day
           FROM cw_partners p LEFT JOIN vip_invite_codes i ON i.id=p.invite_code_id
           LEFT JOIN staff_members s ON s.subject=p.owner_subject
          WHERE p.id=$1 AND ($2 OR p.owner_subject=$3 OR ($4 AND (${financePartner}))) FOR SHARE OF p`,
        [pid, isAdmin(req.staff), req.staff.subject, finance],
      )).rows[0];
      if (!p) throw new HttpError(404, 'VIP 客户不存在或不在你的名下');
      const follow = canFollow(req.staff, p);
      const followups = follow ? (await db.query(
        `SELECT f.id,f.body,f.created_at,to_char(f.next_contact_on,'YYYY-MM-DD') AS next_contact_on,s.name AS author_name
           FROM cw_sales_followups f JOIN staff_members s ON s.subject=f.created_by
          WHERE f.partner_id=$1 ORDER BY f.created_at DESC,f.id DESC LIMIT 100`, [pid],
      )).rows : [];
      const codes = finance ? (
        await db.query(
          'SELECT k.id,k.code,k.name,k.status,k.customer_price_percent,k.commission_bps,k.is_self_code,k.starts_at,k.ends_at,coalesce(sum(c.cash_fen),0)::text AS paid_fen,coalesce(sum(c.used_cash_fen),0)::text AS used_fen,coalesce(sum(c.expected_fen),0)::text AS expected_fen,coalesce(sum(c.unlocked_fen),0)::text AS unlocked_fen FROM cw_codes k LEFT JOIN cw_commissions c ON c.code_id=k.id WHERE k.partner_id=$1 GROUP BY k.id ORDER BY k.is_self_code DESC,k.created_at',
          [pid],
        )
      ).rows : [];
      const contracts = finance ? (
        await db.query(
          'SELECT id,template_version,document_sha256,expires_at,verified_at,verified_by FROM cw_contracts WHERE partner_id=$1 ORDER BY verified_at DESC',
          [pid],
        )
      ).rows : [];
      const orders = finance ? (
        await db.query(
          `SELECT c.public_reference,c.cash_fen::text,c.used_cash_fen::text,c.expected_fen::text,c.unlocked_fen::text,k.code,o.out_trade_no,o.paid_at,o.account_id,o.channel_fee_issue,
      u.email AS customer_email FROM cw_commissions c JOIN cw_codes k ON k.id=c.code_id JOIN payment_orders o ON o.id=c.order_id JOIN "user" u ON u.id=o.created_by WHERE c.partner_id=$1 ORDER BY c.created_at DESC LIMIT 200`,
          [pid],
        )
      ).rows : [];
      const payouts = finance ? (
        await db.query(
          'SELECT id,status,gross_fen::text,withholding_fen::text,bank_last4,created_at,paid_at,reviewed_by,payment_reference FROM cw_payouts WHERE partner_id=$1 ORDER BY created_at DESC LIMIT 100',
          [pid],
        )
      ).rows : [];
      const events = finance ? (
        await db.query(
          `SELECT e.kind,e.occurred_at,e.cash_fen::text,e.commission_fen::text,k.code,o.out_trade_no FROM cw_commission_events e JOIN cw_commissions c ON c.order_id=e.order_id JOIN cw_codes k ON k.id=c.code_id JOIN payment_orders o ON o.id=c.order_id WHERE c.partner_id=$1 ORDER BY e.occurred_at DESC,e.id DESC LIMIT 200`,
          [pid],
        )
      ).rows : [];
      const closes = finance ? (
        await db.query(
          `SELECT x.account_id,x.month,x.closed_at,x.closed_by,x.evidence FROM cw_customer_closes x WHERE EXISTS(SELECT 1 FROM payment_orders o JOIN cw_commissions c ON c.order_id=o.id WHERE o.account_id=x.account_id AND c.partner_id=$1) ORDER BY x.month DESC LIMIT 100`,
          [pid],
        )
      ).rows : [];
      const taskCodes = follow ? (await db.query(
        `SELECT id,code,customer_price_percent,status,starts_at,ends_at,note,created_by,created_at,
                (${validTaskCode}) AS usable
           FROM vip_task_codes WHERE partner_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100`, [pid],
      )).rows : [];
      const discountRequests = follow ? (await db.query(
        `SELECT r.id,r.customer_price_percent,r.status,r.reason,r.created_at,r.decided_at,r.decision_note,
                author.name AS requested_by_name, approver.name AS decided_by_name,c.code AS issued_code
           FROM vip_payment_discount_requests r JOIN staff_members author ON author.subject=r.requested_by
           LEFT JOIN staff_members approver ON approver.subject=r.decided_by
           LEFT JOIN vip_task_codes c ON c.id=r.issued_code_id
          WHERE r.partner_id=$1 ORDER BY (r.status='pending') DESC,r.created_at DESC,r.id DESC LIMIT 30`, [pid],
      )).rows : [];
      const codeRequests = follow ? (await db.query(
        `SELECT r.*, c.code AS issued_code,
                boss.name AS boss_name, owner.name AS owner_name, u.name AS requester_name
           FROM vip_code_requests r
           JOIN "user" u ON u.id=r.requested_by
           LEFT JOIN cw_codes c ON c.id=r.issued_code_id
           LEFT JOIN staff_members boss ON boss.subject=r.boss_by
           LEFT JOIN staff_members owner ON owner.subject=r.owner_by
          WHERE r.partner_id=$1
          ORDER BY (r.status IN ('pending_boss','pending_owner')) DESC,r.created_at DESC,r.id DESC LIMIT 50`, [pid],
      )).rows : [];
      const activationExceptions = follow ? (await db.query(
        `SELECT e.id,e.status,e.request_reason,e.decision_reason,e.created_at,e.decided_at,e.source_audit_id,
                s.name AS requested_by_name,d.name AS decided_by_name,o.id AS order_id,o.out_trade_no,o.amount_fen::text,o.face_fen::text,
                o.status AS order_status,o.refunded_fen::text,l.created_at AS credited_at,
                EXISTS(SELECT 1 FROM payment_refunds r WHERE r.order_id=o.id AND r.status IN ('pending','succeeded')) AS refund
           FROM vip_activation_exceptions e JOIN cw_partners p ON p.id=e.partner_id
           JOIN payment_orders o ON o.id=e.order_id ${rechargeLedger}
           LEFT JOIN staff_members s ON s.subject=e.requested_by LEFT JOIN staff_members d ON d.subject=e.decided_by
          WHERE e.partner_id=$1 ORDER BY (e.status='pending') DESC,e.created_at DESC,e.id DESC LIMIT 50`,
        [pid],
      )).rows : [];
      const recharges = follow ? (await db.query(
        `SELECT ${rechargeFields}
           FROM cw_partners p JOIN billing_accounts a ON a.owner_id=p.user_id
           JOIN payment_orders o ON o.account_id=a.id ${rechargeLedger}
          WHERE p.id=$1 ORDER BY (o.out_trade_no=$2) DESC NULLS LAST,o.created_at DESC,o.id DESC LIMIT 100`, [pid, orderNumber],
      )).rows : [];
      const qualifying = follow && p.status === 'confirmed' ? await qualifyingVipRecharge(db, pid) : null;
      return {
        partner: {
          ...publicPartner(p), owner_subject: p.owner_subject, owner_name: p.owner_name,
          bank_last4: finance ? p.bank_last4 : undefined,
          bank_verified: finance ? publicPartner(p).bank_verified : undefined,
          invite_code: follow ? p.invite_code : null, next_contact_on: follow ? p.contact_day : null,
        },
        can_follow: follow, finance,
        viewer_subject: req.staff.subject, is_owner: p.owner_subject === req.staff.subject,
        administrator: isAdmin(req.staff),
        followups, contract_current:p.contract_current,
        codes,
        contracts,
        orders,
        events,
        payouts,
        closes,
        task_codes: taskCodes,
        discount_requests: discountRequests,
        code_requests: codeRequests,
        recharges,
        activation_exceptions: activationExceptions,
        discount_payments: recharges.filter((order) => order.vip_payment),
        activate_min_cash_fen: VIP_ACTIVATE_MIN_CASH_FEN,
        activation_progress: await vipActivationProgress(db,pid),
        can_activate: p.status === 'confirmed' && Boolean(qualifying),
        available_fen: finance ? await available(db, pid) : null,
      };
    });
    res.set('Cache-Control', 'no-store');
    res.json(detail);
  });
  app.post('/api/staff/cw/:partner/promotion-trial', requireStaff, async (req, res) => {
    admin(req);
    const pid = id(req.params.partner);
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') throw new HttpError(400, '请选择开通或撤回试用');
    const reason = text(req.body?.reason, '原因', 300);
    const result = await transaction(pool, async (db) => {
      const p = await ownedPartner(db, pid, req.staff);
      if (enabled && p.status !== 'active') throw new HttpError(409, '只有正式 VIP 可开通推广试用');
      const row = (await db.query(
        `UPDATE cw_partners SET promotion_trial_until=CASE WHEN $2 THEN
            CASE WHEN promotion_trial_until > statement_timestamp() THEN promotion_trial_until
              ELSE statement_timestamp()+interval '7 days' END
            ELSE NULL END
          WHERE id=$1 RETURNING promotion_trial_until`,
        [pid, enabled],
      )).rows[0];
      const enabledCodes = enabled
        ? (await db.query('SELECT enable_eligible_cw_promotions($1) AS count', [pid])).rows[0].count
        : 0;
      await audit(db, req.actor, 'cw.promotion_trial_changed', null, pid, {
        reason, enabled, until: row.promotion_trial_until, enabled_pending_codes: enabledCodes,
      });
      return row;
    });
    res.json(result);
  });

  app.post('/api/staff/cw/:partner/contract', requireStaff, async (req, res) => {
    admin(req);
    const b = req.body || {},
      pid = id(req.params.partner),
      version = text(b.template_version, '合同版本', 80),
      reference = text(b.signature_reference, '签约服务商凭证编号', 200),
      identity = text(b.identity_reference, '实名核验凭证编号', 200),
      sha = String(b.document_sha256 || ''),
      expires = new Date(b.expires_at);
    if (!/^[a-f0-9]{64}$/.test(sha) || !Number.isFinite(expires.getTime()) || expires <= new Date())
      throw new HttpError(400, '合同哈希或有效期不正确');
    if (b.verified !== true) throw new HttpError(400, '请核验双方签署记录及身份凭证');
    await transaction(pool, async (db) => {
      const p = (await db.query('SELECT id FROM cw_partners WHERE id=$1 FOR UPDATE', [pid])).rows[0];
      if (!p) throw new HttpError(404, 'VIP 不存在');
      await db.query(
        'INSERT INTO cw_contracts(partner_id,template_version,document_sha256,signature_reference,identity_reference,expires_at,verified_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [pid, version, sha, reference, identity, expires, req.staff.subject],
      );
      const { count } = (await db.query('SELECT enable_eligible_cw_promotions($1) AS count', [pid])).rows[0];
      await audit(db, req.actor, 'cw.contract_verified', null, pid, {
        version, document_sha256: sha, enabled_pending_codes: count,
      });
    });
    res.json({ ok: true });
  });

  // Interview confirmation: pending → confirmed. Applicant may then receive a discount code
  // and recharge; formal VIP still requires a separate sales activation after payment check.
  app.post('/api/staff/cw/:partner/confirm', requireStaff, async (req, res) => {
    business(req);
    const pid = id(req.params.partner);
    await transaction(pool, async (db) => {
      const p = await ownedPartner(db, pid, req.staff);
      if (p.status === 'active') throw new HttpError(409, '该申请已是正式 VIP，无需重复确认');
      if (p.status === 'confirmed') throw new HttpError(409, '已面试确认，请发放打折码；客户充值后由销售核验并确认正式 VIP');
      if (p.status !== 'pending') throw new HttpError(409, '当前状态不可确认');
      await db.query(
        "UPDATE cw_partners SET status='confirmed',confirmed_by=$2,confirmed_at=now() WHERE id=$1",
        [pid, req.staff.subject],
      );
      await audit(db, req.actor, 'cw.confirmed', null, pid, {
        note: optionalNote(req.body?.note, 300),
      });
    });
    res.json({ ok: true });
  });

  // Sales grants formal VIP after verified cumulative net cash reaches ¥100.
  app.post('/api/staff/cw/:partner/activate', requireStaff, async (req, res) => {
    business(req);
    const pid = id(req.params.partner);
    const result = await transaction(pool, async (db) => {
      const ref=(await db.query('SELECT user_id,owner_subject FROM cw_partners WHERE id=$1',[pid])).rows[0];
      if(!ref||!canFollow(req.staff,ref))throw new HttpError(404,'VIP 客户不存在或不在你的名下');
      // Checkout and metering lock account before partner/pack: keep that order.
      await db.query('SELECT id FROM billing_accounts WHERE owner_id=$1 FOR UPDATE',[ref.user_id]);
      const p = await ownedPartner(db, pid, req.staff);
      if (p.status === 'active') throw new HttpError(409, '已是正式 VIP');
      if (p.status !== 'confirmed') throw new HttpError(409, '请先完成面试确认并等待客户充值');
      const paid = await qualifyingVipRecharge(db, pid);
      if (!paid)
        throw new HttpError(
          409,
          `累计有效实付尚未满 ¥${(VIP_ACTIVATE_MIN_CASH_FEN / 100).toFixed(0)}，请核验原单；赠送和已退款金额不计入`,
        );
      await db.query(
        "UPDATE cw_partners SET status='active',activated_at=coalesce(activated_at,now()) WHERE id=$1",
        [pid],
      );
      await db.query("SELECT reserve_vip_activation($1,'activation',10000)",[pid]);
      await db.query('SELECT enable_eligible_cw_promotions($1)', [pid]);
      await audit(db, req.actor, 'cw.activated', null, pid, {
        order_ids: paid.orders.map(o=>o.id),
        order_id: paid.id,
        amount_fen: paid.amount_fen,
        out_trade_no: paid.out_trade_no,
        note: optionalNote(req.body?.note, 300),
      });
      return paid;
    });
    res.json({ ok: true, payment: result });
  });

  app.post('/api/staff/cw/:partner/activation-exceptions', requireStaff, async (req, res) => {
    business(req);
    const pid = id(req.params.partner);
    const merchantOrder = text(req.body?.out_trade_no, '商户订单号', 64);
    const reason = text(req.body?.reason, '申请原因', 500);
    const request = await transaction(pool, async (db) => {
const ref=(await db.query('SELECT user_id,owner_subject FROM cw_partners WHERE id=$1',[pid])).rows[0];
      if(!ref||!canFollow(req.staff,ref))throw new HttpError(404,'VIP 客户不存在或不在你的名下');
      await verifiedExceptionOrder(db,ref.user_id,merchantOrder);
      const p = await ownedPartner(db, pid, req.staff);
      if (p.status !== 'confirmed') throw new HttpError(409, '只有已通过面试、待开通的客户可以申请原单特批');
      const order = await verifiedExceptionOrder(db, p.user_id, merchantOrder);
      const existing = (await db.query(
        "SELECT 1 FROM vip_activation_exceptions WHERE order_id=$1", [order.id],
      )).rowCount || (await db.query(
        "SELECT 1 FROM audit_events WHERE action='cw.activated' AND subject_id=$1 AND detail->>'order_id'=$2 LIMIT 1",
        [pid, order.id],
      )).rowCount;
      if (existing) throw new HttpError(409, '该原单已用于开通或提交过特批');
      const row = (await db.query(
        `INSERT INTO vip_activation_exceptions(partner_id,order_id,request_reason,requested_by)
         VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id,status`, [pid, order.id, reason, req.staff.subject],
      )).rows[0];
      if (!row) throw new HttpError(409, '该客户已有待审批的原单特批');
      await audit(db, req.actor, 'cw.activation_exception_requested', null, pid, {
        exception_id: row.id, order_id: order.id, out_trade_no: order.out_trade_no, amount_fen: order.amount_fen, reason,
      });
      return row;
    });
    res.status(201).json(request);
  });

  app.post('/api/staff/cw/:partner/activation-exceptions/:request/decision', requireStaff, async (req, res) => {
    admin(req);
    const pid = id(req.params.partner), rid = id(req.params.request), state = req.body?.status;
    if (!['approved', 'rejected'].includes(state)) throw new HttpError(400, '审批结果不正确');
    const reason = text(req.body?.reason, '审批原因', 500);
    await transaction(pool, async (db) => {
      if (!(await db.query(
        "SELECT subject FROM staff_members WHERE subject=$1 AND role='platform_admin' AND status='active' FOR SHARE",
        [req.staff.subject],
      )).rowCount) throw new HttpError(403, '需要管理员权限');
const ref=(await db.query('SELECT e.order_id,o.account_id FROM vip_activation_exceptions e JOIN payment_orders o ON o.id=e.order_id WHERE e.id=$1 AND e.partner_id=$2',[rid,pid])).rows[0];
      if(!ref)throw new HttpError(404,'原单特批不存在');
      await db.query('SELECT id FROM payment_orders WHERE id=$1 FOR UPDATE',[ref.order_id]);
      await db.query('SELECT id FROM billing_accounts WHERE id=$1 FOR UPDATE',[ref.account_id]);
      const p = await ownedPartner(db, pid, req.staff);
      const request = (await db.query(
        `SELECT e.status,e.order_id,o.out_trade_no FROM vip_activation_exceptions e
         JOIN payment_orders o ON o.id=e.order_id WHERE e.id=$1 AND e.partner_id=$2 FOR UPDATE OF e`, [rid, pid],
      )).rows[0];
      if (!request) throw new HttpError(404, '原单特批不存在');
      if (request.status !== 'pending') throw new HttpError(409, '该特批已处理');
      const evidence = { exception_id: rid, order_id: request.order_id, out_trade_no: request.out_trade_no, reason };
      if (state === 'approved') {
        if (p.status !== 'confirmed') throw new HttpError(409, '当前客户状态不可特批开通');
        const paid = await verifiedExceptionOrder(db, p.user_id, request.out_trade_no);
        if (paid.id !== request.order_id) throw new HttpError(409, '原单关联已变化，请重新核对');
        evidence.amount_fen = paid.amount_fen;
        evidence.credited_at = paid.credited_at;
        await db.query("UPDATE cw_partners SET status='active',activated_at=now() WHERE id=$1", [pid]);
        await db.query('SELECT enable_eligible_cw_promotions($1)', [pid]);
      }
      await db.query(
        'UPDATE vip_activation_exceptions SET status=$2,decided_by=$3,decided_at=now(),decision_reason=$4 WHERE id=$1',
        [rid, state, req.staff.subject, reason],
      );
      await audit(db, req.actor, 'cw.activation_exception_' + state, null, pid, evidence);
      if (state === 'approved') {await db.query("SELECT reserve_vip_activation($1,'exception',10000)",[pid]);await audit(db, req.actor, 'cw.activated', null, pid, evidence);}
    });
    res.json({ ok: true });
  });

  // The default payment code is bound to the applicant. A retry returns the current code.
  app.post('/api/staff/cw/:partner/task-code', requireStaff, async (req, res) => {
    business(req);
    const b = req.body || {}, pid = id(req.params.partner);
    if (b.customer_price_percent != null && b.customer_price_percent !== VIP_SELF_PERCENT)
      throw new HttpError(403, '非 5 折付款码须由管理员特批');
    const requestedCode = normalizedInvite(b.code);
    if (requestedCode && !/^[A-Z0-9_-]{2,32}$/.test(requestedCode)) throw new HttpError(400, '付款码格式不正确');
    const endsAt = b.ends_at ? new Date(b.ends_at) : null;
    if (endsAt && (!Number.isFinite(endsAt.getTime()) || endsAt <= new Date()))
      throw new HttpError(400, '付款码有效期不正确');
    const note = optionalNote(b.note, 200);
    const c = await transaction(pool, async (db) => {
      canIssuePaymentCode(await ownedPartner(db, pid, req.staff));
      const current = (await db.query(
        `SELECT id,code,customer_price_percent,status,starts_at,ends_at FROM vip_task_codes
          WHERE partner_id=$1 AND ${validTaskCode} ORDER BY created_at DESC,id DESC LIMIT 1`, [pid],
      )).rows[0];
      if (current && requestedCode && current.code !== requestedCode)
        throw new HttpError(409, '已有可用付款码');
      return current || issuePaymentCode(db, req, pid, VIP_SELF_PERCENT, { requestedCode, endsAt, note });
    });
    res.status(201).json(c);
  });

  app.post('/api/staff/cw/:partner/discount-requests', requireStaff, async (req, res) => {
    business(req);
    const pid = id(req.params.partner);
    const percent = integer(req.body?.customer_price_percent, 1, 100, '实付比例');
    if (percent === VIP_SELF_PERCENT) throw new HttpError(400, '5 折可直接生成付款码');
    const reason = text(req.body?.reason, '特批原因', 300);
    const request = await transaction(pool, async (db) => {
      canIssuePaymentCode(await ownedPartner(db, pid, req.staff));
      const proposed = (await db.query(
        `INSERT INTO vip_payment_discount_requests(partner_id,customer_price_percent,reason,requested_by)
         VALUES($1,$2,$3,$4) ON CONFLICT(partner_id) WHERE status='pending' DO NOTHING
         RETURNING id,customer_price_percent,status`, [pid, percent, reason, req.staff.subject],
      )).rows[0];
      if (!proposed) throw new HttpError(409, '该客户已有待审批的折扣申请');
      await audit(db, req.actor, 'cw.payment_discount_requested', null, proposed.id, { partner_id: pid, percent });
      return proposed;
    });
    res.status(201).json(request);
  });

  app.post('/api/staff/cw/:partner/discount-requests/:request/decision', requireStaff, async (req, res) => {
    admin(req);
    const pid = id(req.params.partner), rid = id(req.params.request), state = req.body?.status;
    if (!['approved', 'rejected'].includes(state)) throw new HttpError(400, '审批结果不正确');
    const note = state === 'rejected' ? text(req.body?.decision_note, '退回原因', 300) : optionalNote(req.body?.decision_note, 300);
    const result = await transaction(pool, async (db) => {
      const p = await ownedPartner(db, pid, req.staff);
      const pending = (await db.query(
        'SELECT customer_price_percent,status FROM vip_payment_discount_requests WHERE id=$1 AND partner_id=$2 FOR UPDATE',
        [rid, pid],
      )).rows[0];
      if (!pending) throw new HttpError(404, '折扣申请不存在');
      if (pending.status !== 'pending') throw new HttpError(409, '该折扣申请已处理');
      let issued = null;
      if (state === 'approved') {
        canIssuePaymentCode(p);
        await db.query("UPDATE vip_task_codes SET status='paused' WHERE partner_id=$1 AND status='active'", [pid]);
        issued = await issuePaymentCode(db, req, pid, pending.customer_price_percent);
      }
      await db.query(
        `UPDATE vip_payment_discount_requests SET status=$2,decision_note=$3,decided_by=$4,decided_at=now(),issued_code_id=$5 WHERE id=$1`,
        [rid, state, note, req.staff.subject, issued?.id || null],
      );
      await audit(db, req.actor, 'cw.payment_discount_decided', null, rid, {
        partner_id: pid, status: state, percent: pending.customer_price_percent, issued_code_id: issued?.id || null,
      });
      return issued;
    });
    res.json({ ok: true, payment_code: result });
  });

  // Two-stage approval for VIP special-code requests: boss first, then the VIP's
  // account manager. A code is issued only after both stages pass.
  app.post('/api/staff/cw/:partner/code-requests/:request/decision', requireStaff, async (req, res) => {
    business(req);
    const pid = id(req.params.partner), rid = id(req.params.request),
      state = req.body?.status;
    if (!['approved', 'rejected'].includes(state)) throw new HttpError(400, '审批结果不正确');
    const note = state === 'rejected' ? text(req.body?.decision_note, '退回原因', 300) : optionalNote(req.body?.decision_note, 300);
    const result = await transaction(pool, async (db) => {
      const p = await ownedPartner(db, pid, req.staff);
      const r = (await db.query(
        'SELECT * FROM vip_code_requests WHERE id=$1 AND partner_id=$2 FOR UPDATE', [rid, pid],
      )).rows[0];
      if (!r) throw new HttpError(404, '特批申请不存在');
      const isOwner = p.owner_subject === req.staff.subject;
      const isBoss = isAdmin(req.staff);
      // Approvals and rejections use the same stage-specific authority as the UI.
      // Both rows stay locked through issuance, so retries cannot issue another code.
      if (!['pending_boss', 'pending_owner'].includes(r.status)) throw new HttpError(409, '该特批申请已经处理过');
      if (r.status === 'pending_boss' && !isBoss) throw new HttpError(403, '特批申请须由老板先审批');
      if (r.status === 'pending_owner' && !isOwner) throw new HttpError(403, '最终审批须由该 VIP 的负责员工完成');
      let next = r.status, issued = null;
      if (state === 'rejected') {
        next = 'rejected';
        await db.query(
          `UPDATE vip_code_requests SET status='rejected',
             ${r.status === 'pending_boss' ? 'boss_by' : 'owner_by'}=$2,
             ${r.status === 'pending_boss' ? 'boss_at' : 'owner_at'}=now(),
             ${r.status === 'pending_boss' ? 'boss_note' : 'owner_note'}=$3 WHERE id=$1`,
          [rid, req.staff.subject, note],
        );
      } else if (r.status === 'pending_boss') {
        if (r.boss_by === req.staff.subject) throw new HttpError(409, '提出人不能审批自己的申请');
        next = 'pending_owner';
        await db.query(
          `UPDATE vip_code_requests SET status='pending_owner',boss_by=$2,boss_at=now(),boss_note=$3 WHERE id=$1`,
          [rid, req.staff.subject, note],
        );
      } else if (r.status === 'pending_owner') {
        // Model-scoped codes are retired. Never silently broaden a historical
        // request into an all-model code; it can still be rejected and resubmitted.
        if (r.model_ids.length) throw new HttpError(409, '历史模型专属申请不能发放通用码，请退回后重新申请全模型特批');
        if (p.status !== 'active') throw new HttpError(409, '请先开通正式 VIP 再发码');
        const expiresAt = await promotionEndsAt(db, p);
        const name = '通用特批码';
        issued = (await db.query(
          `INSERT INTO cw_codes(partner_id,code,name,customer_price_percent,commission_bps,status,starts_at,ends_at,model_id)
           VALUES($1,$2,$3,$4,$5,'active',statement_timestamp(),$6,NULL)
           RETURNING id,code,name,status,customer_price_percent`,
          [p.id, await uniqueCode(db), name, r.customer_price_percent, commissionBps(r.customer_price_percent), expiresAt],
        )).rows[0];
        next = 'approved';
        await db.query(
          `UPDATE vip_code_requests SET status='approved',owner_by=$2,owner_at=now(),owner_note=$3,issued_code_id=$4 WHERE id=$1`,
          [rid, req.staff.subject, note, issued.id],
        );
      } else {
        throw new HttpError(409, '该特批申请已经处理过');
      }
      await audit(db, req.actor, 'cw.code_request_' + next, null, rid, { partner_id: pid, issued_code_id: issued?.id || null });
      return { status: next, issued_code: issued?.code || null, id: rid };
    });
    await queueVipCodeRequestMail(pool, cfg, mail, rid, state === 'rejected' ? 'rejected' : result.status === 'approved' ? 'owner_approved' : 'boss_approved');
    res.json(result);
  });

  app.post('/api/staff/cw/:partner/status', requireStaff, async (req, res) => {
    admin(req);
    const state = req.body?.status;
    if (!['suspended', 'rejected'].includes(state))
      throw new HttpError(400, '仅可暂停或拒绝，启用须销售确认');
    await transaction(pool, async (db) => {
      await db.query('UPDATE cw_partners SET status=$2 WHERE id=$1', [id(req.params.partner), state]);
      await audit(db, req.actor, 'cw.status_changed', null, req.params.partner, {
        status: state,
        reason: text(req.body.reason, '原因', 300),
        customer_feedback: optionalNote(req.body.customer_feedback, 300),
      });
    });
    res.json({ ok: true });
  });
  app.post('/api/staff/cw/codes/:code/review', requireStaff, async (req, res) => {
    requireFinance(req);
    const b = req.body || {},
      cid = id(req.params.code),
      state = b.status;
    if (!['active', 'paused', 'rejected'].includes(state)) throw new HttpError(400, '审核状态不正确');
    await transaction(pool, async (db) => {
      const c = (await db.query('SELECT * FROM cw_codes WHERE id=$1 FOR UPDATE', [cid])).rows[0];
      if (!c) throw new HttpError(404, '推广码不存在');
      if(c.ends_at && new Date(c.ends_at)<=new Date())throw new HttpError(409,'推广码已过期作废，不能恢复或复用');
      if (state === 'active') {
        if (
          !(
            await db.query(
              `SELECT 1 FROM cw_partners p WHERE p.id=$1 AND p.status='active' AND ${promotionEligible('$2::boolean')}`,
              [c.partner_id, c.is_self_code],
            )
          ).rowCount
        )
          throw new HttpError(409, '请先开通正式 VIP');
        const percent = c.model_id ? c.customer_price_percent : integer(b.customer_price_percent, 50, 100, '价格比例'),
          start = new Date(b.starts_at),
          end = new Date(b.ends_at);
        if (
          !Number.isFinite(start.getTime()) ||
          !Number.isFinite(end.getTime()) ||
          end <= start ||
          end <= new Date()
        )
          throw new HttpError(400, '活动有效期不正确');
        if ((await db.query('SELECT 1 FROM discount_grants WHERE upper(promo_code)=$1', [c.code])).rowCount)
          throw new HttpError(409, '此码与历史活动冲突，请联系管理员');
        await db.query(
          'UPDATE cw_codes SET status=$2,customer_price_percent=$3,commission_bps=$4,starts_at=$5,ends_at=$6,approved_by=$7 WHERE id=$1',
          [cid, state, percent, c.model_id?0:commissionBps(percent), start, end, req.staff.subject],
        );
      } else await db.query('UPDATE cw_codes SET status=$2 WHERE id=$1', [cid, state]);
      await audit(db, req.actor, 'cw.code_reviewed', null, cid, {
        status: state,
        percent: b.customer_price_percent || null,
      });
    });
    res.json({ ok: true });
  });
  app.post('/api/staff/cw/:partner/private', requireStaff, async (req, res) => {
    business(req);
    const scope = req.body?.scope;
    if (scope === 'bank') requireFinance(req);
    const finance = scope !== 'contact' && hasFinance(req.staff);
    const pid = id(req.params.partner), reason = text(req.body?.reason, '查看原因', 200);
    const result = await transaction(pool, async (db) => {
      const p = scope === 'bank'
        ? (await db.query('SELECT * FROM cw_partners WHERE id=$1', [pid])).rows[0]
        : await ownedPartner(db, pid, req.staff, false);
      if (!p) throw new HttpError(404, 'VIP 不存在');
      await audit(db, req.actor, 'cw.private_viewed', null, pid, {
        reason, scope: scope === 'bank' ? 'bank' : finance ? 'contact+bank' : 'contact',
      });
      return {
        contact: scope === 'bank' ? undefined : box.open(p.contact_cipher),
        bank: finance && p.bank_cipher ? box.open(p.bank_cipher) : null,
        bank_version: finance ? p.bank_version : undefined,
      };
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  });
  app.post('/api/staff/cw/:partner/bank-verify', requireStaff, async (req, res) => {
    requireFinance(req);
    const pid = id(req.params.partner),
      version = integer(req.body?.bank_version, 1, 100000, '银行卡版本');
    await transaction(pool, async (db) => {
      const r = await db.query(
        'UPDATE cw_partners SET bank_verified_version=$2 WHERE id=$1 AND bank_version=$2 AND bank_cipher IS NOT NULL RETURNING id',
        [pid, version],
      );
      if (!r.rowCount) throw new HttpError(409, '银行卡已变更，请重新核验');
      await audit(db, req.actor, 'cw.bank_verified', null, pid, {
        bank_version: version,
        evidence: text(req.body.evidence, '本人账户核验凭证', 200),
      });
    });
    res.json({ ok: true });
  });
  app.post('/api/staff/cw/customer-closes', requireStaff, async (req, res) => {
    requireFinance(req);
    const b = req.body || {},
      account = id(b.account_id),
      m = month(b.month),
      evidence = text(b.evidence, '客户月结凭证', 300);
    await transaction(pool, async (db) => {
      await db.query('SELECT id FROM billing_accounts WHERE id=$1 FOR UPDATE', [account]);
      const ended = (
        await db.query(
          "SELECT (($1||'-01')::timestamp+interval '1 month') AT TIME ZONE 'Asia/Shanghai' <= now() AS ok",
          [m],
        )
      ).rows[0].ok;
      if (!ended) throw new HttpError(409, '自然月尚未结束');
      const busy = (
        await db.query(
          "SELECT 1 FROM customer_calls WHERE account_id=$1 AND status IN ('pending','awaiting_bill') AND created_at < (($2||'-01')::timestamp+interval '1 month') AT TIME ZONE 'Asia/Shanghai'",
          [account, m],
        )
      ).rowCount;
      if (busy) throw new HttpError(409, '客户仍有待结算调用');
      const mismatch = (
        await db.query(
          `SELECT 1 FROM cw_commissions c JOIN payment_orders o ON o.id=c.order_id WHERE o.account_id=$1 AND EXISTS(SELECT 1 FROM cw_commission_events e WHERE e.order_id=o.id AND e.kind='used' AND to_char(e.occurred_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM')=$2) AND (o.channel_fee_issue IS NOT NULL OR o.channel_fee_source IS NULL OR o.channel_fee_source NOT IN ('wechat_bill','alipay_bill') OR EXISTS(SELECT 1 FROM payment_refunds r WHERE r.order_id=o.id AND r.status='pending'))`,
          [account, m],
        )
      ).rowCount;
      if (mismatch) throw new HttpError(409, '相关收款账单或退款尚未核对完成');
      await db.query(
        'INSERT INTO cw_customer_closes(account_id,month,evidence,closed_by) VALUES($1,$2,$3,$4) ON CONFLICT(account_id,month) DO NOTHING',
        [account, m, evidence, req.staff.subject],
      );
      await audit(db, req.actor, 'cw.customer_month_closed', null, account, { month: m, evidence });
    });
    res.json({ ok: true });
  });
  app.post('/api/staff/cw/payouts/:payout/review', requireStaff, async (req, res) => {
    requireFinance(req);
    const pid = id(req.params.payout),
      b = req.body || {};
    if (!['approved', 'rejected'].includes(b.status)) throw new HttpError(400, '审核状态不正确');
    await transaction(pool, async (db) => {
      const r = (await db.query('SELECT * FROM cw_payouts WHERE id=$1 FOR UPDATE', [pid])).rows[0];
      if (!r || r.status !== 'requested') throw new HttpError(409, '提现已处理');
      if (b.status === 'approved') {
        const p = (await db.query('SELECT * FROM cw_partners WHERE id=$1', [r.partner_id])).rows[0];
        if (p.status !== 'active' || p.bank_verified_version !== r.bank_version)
          throw new HttpError(409, '合作状态或银行卡核验已变化');
        const bad = (
          await db.query(
            `SELECT 1 FROM cw_payout_items i JOIN cw_commission_events e ON e.id=i.event_id JOIN payment_orders o ON o.id=e.order_id WHERE i.payout_id=$1 AND (o.channel_fee_issue IS NOT NULL OR EXISTS(SELECT 1 FROM payment_refunds r WHERE r.order_id=o.id AND r.status='pending'))`,
            [pid],
          )
        ).rowCount;
        if (bad) throw new HttpError(409, '相关交易存在待处理退款或对账异常');
      }
      const tax = integer(b.withholding_fen ?? 0, 0, Number(r.gross_fen) - 1, '代扣税额');
      await db.query(
        'UPDATE cw_payouts SET status=$2,withholding_fen=$3,reviewed_by=$4,evidence=$5 WHERE id=$1',
        [pid, b.status, tax, req.staff.subject, text(b.evidence, '审核依据', 300)],
      );
      if (b.status === 'rejected')
        await db.query('UPDATE cw_payout_items SET released_at=now() WHERE payout_id=$1', [pid]);
      await audit(db, req.actor, 'cw.payout_reviewed', null, pid, { status: b.status, withholding_fen: tax });
    });
    res.json({ ok: true });
  });
  app.post('/api/staff/cw/payouts/:payout/payment-details', requireStaff, async (req, res) => {
    requireFinance(req);
    const r = (
      await pool.query("SELECT * FROM cw_payouts WHERE id=$1 AND status='approved'", [id(req.params.payout)])
    ).rows[0];
    if (!r) throw new HttpError(409, '请先完成提现审核');
    await audit(pool, req.actor, 'cw.payout_bank_viewed', null, r.id, {
      reason: text(req.body.reason, '查看原因', 200),
    });
    res.json({
      id: r.id,
      net_fen: (BigInt(r.gross_fen) - BigInt(r.withholding_fen)).toString(),
      bank: box.open(r.bank_cipher),
    });
  });
  app.post('/api/staff/cw/payouts/:payout/complete', requireStaff, async (req, res) => {
    requireFinance(req);
    const pid = id(req.params.payout),
      b = req.body || {};
    if (!['paid', 'failed'].includes(b.status))
      throw new HttpError(400, '仅确认银行最终结果，未知结果请保持处理中');
    await transaction(pool, async (db) => {
      const r = (await db.query('SELECT * FROM cw_payouts WHERE id=$1 FOR UPDATE', [pid])).rows[0];
      if (!r || r.status !== 'approved') throw new HttpError(409, '仅可确认已审核提现');
      const ref = text(b.payment_reference, '银行流水或失败查询编号', 160),
        evidence = text(b.evidence, '银行最终结果凭证', 300);
      if (b.bank_result_verified !== true) throw new HttpError(400, '请先核验银行最终结果');
      await db.query(
        "UPDATE cw_payouts SET status=$2,payment_reference=$3,evidence=$4,paid_at=CASE WHEN $2='paid' THEN now() ELSE NULL END WHERE id=$1",
        [pid, b.status, ref, evidence],
      );
      if (b.status === 'failed')
        await db.query('UPDATE cw_payout_items SET released_at=now() WHERE payout_id=$1', [pid]);
      await audit(db, req.actor, 'cw.payout_completed', null, pid, { status: b.status, reference: ref });
    });
    res.json({ ok: true });
  });
}
