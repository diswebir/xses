'use strict';
// Multi-tenant isolation tests. They need a real MySQL database.
// Run with: TEST_DB_NAME=... TEST_DB_USER=... TEST_DB_PASSWORD=... npm test
// Without these variables the suite is skipped.
const test = require('node:test');
const assert = require('node:assert');

const enabled = !!process.env.TEST_DB_NAME;

test('center A cannot read or act on center B data', { skip: !enabled && 'TEST_DB_NAME not set' }, async () => {
  process.env.DB_NAME = process.env.TEST_DB_NAME;
  process.env.DB_USER = process.env.TEST_DB_USER;
  process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD || '';
  process.env.DB_HOST = process.env.TEST_DB_HOST || '127.0.0.1';
  process.env.ENCRYPTION_KEY = 'test-key';
  const db = require('../src/db');
  const clinic = require('../src/services/clinic');
  const billing = require('../src/services/billing');
  await db.migrate();
  const { hashPassword } = require('../src/security');
  const h = await hashPassword('x'.repeat(12));
  const a = await clinic.createCenterWithOwner({ name: 'A', ownerName: 'a', ownerEmail: `a${Date.now()}@t.io`, ownerPasswordHash: h });
  const b = await clinic.createCenterWithOwner({ name: 'B', ownerName: 'b', ownerEmail: `b${Date.now()}@t.io`, ownerPasswordHash: h });
  const plan = await billing.createPlan({ name: 'p', price: 0, maxPatients: 5, durationDays: 30, tests: ['ipip_neo_300'] });
  await billing.activateSubscription({ centerId: a, planId: plan });
  await billing.activateSubscription({ centerId: b, planId: plan });
  const owner = await db.one('SELECT * FROM users WHERE center_id = ? LIMIT 1', [a]);
  const { id } = await clinic.createAssignment({ user: owner, testKey: 'ipip_neo_300', ip: '127.0.0.1' });
  assert.ok(id);
  // Center B must not see A's assignment, even with its id.
  assert.strictEqual(await clinic.getAssignment(b, id), null);
  assert.strictEqual(await clinic.getReport(b, id), null);
  assert.strictEqual(await clinic.lockReport({ user: { id: 0, center_id: b }, assignmentId: id }), false);
  await db.close();
});
