import test from 'node:test';
import assert from 'node:assert/strict';
import {isCompanyEmployee,isCompanyEmployeeEmail} from '../src/organizations.mjs';

test('company employee emails cover Glocal staff domains',()=>{
 assert.equal(isCompanyEmployeeEmail('sales@glocalstorage.com'),true);
 assert.equal(isCompanyEmployeeEmail('dev@glocalstorage.semifly.ai'),true);
 assert.equal(isCompanyEmployeeEmail('customer@example.com'),false);
 assert.equal(isCompanyEmployeeEmail('someone@semifly.ai'),false);
});

test('company employee identity beats VIP partner status inputs',()=>{
 const org='958980f5-68b6-49fe-b4a4-8484d8e2577c';
 assert.equal(isCompanyEmployee({email:'sales@glocalstorage.com',staff:{role:'platform_admin'},organizations:[{id:org}],employeeOrgId:org}),true);
 assert.equal(isCompanyEmployee({email:'vip@customer.test',staff:null,organizations:[],employeeOrgId:org}),false);
 assert.equal(isCompanyEmployee({email:'vip@customer.test',staff:null,organizations:[{id:org}],employeeOrgId:org}),true);
 assert.equal(isCompanyEmployee({email:'vip@customer.test',staff:{role:'operations'},organizations:[],employeeOrgId:null}),true);
});
