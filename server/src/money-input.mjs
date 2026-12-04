import { HttpError } from './core.mjs';

/** "12.5" yuan to fen. Money never passes through floating point. */
export function fen(value, label, maxYuan = 100000000) {
 const raw = String(value ?? '').trim();
 if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(raw)) throw new HttpError(400, `${label}需为最多两位小数的人民币金额`);
 const [whole, decimal = ''] = raw.split('.'), amount = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
 if (amount < 1 || amount > maxYuan * 100) throw new HttpError(400, `${label}超出允许范围`);
 return amount;
}
