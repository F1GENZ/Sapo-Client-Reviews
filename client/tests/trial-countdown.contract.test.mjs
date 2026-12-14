import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DAY_MS,
  formatCountdownCompact,
  formatCountdownLong,
  resolveTrialState,
} from '../src/common/trialCountdown.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, '..');

test('resolveTrialState calculates active 7-day trial, urgent window, expired trial, and paid override', () => {
  const now = Date.parse('2026-12-14T12:00:00.000Z');

  const active = resolveTrialState(
    {
      installedAt: new Date(now - 2 * DAY_MS).toISOString(),
      trialDays: 7,
      rawPlan: 'free',
      billingStatus: 'shadow_active',
    },
    now,
  );
  assert.equal(active.trialDays, 7);
  assert.equal(active.isActiveTrial, true);
  assert.equal(active.isExpired, false);
  assert.equal(active.isUrgent, false);
  assert.equal(active.remainingMs, 5 * DAY_MS);

  const urgent = resolveTrialState(
    {
      installedAt: new Date(now - 6 * DAY_MS).toISOString(),
      trialDays: 7,
      rawPlan: 'free',
    },
    now,
  );
  assert.equal(urgent.isActiveTrial, true);
  assert.equal(urgent.isUrgent, true);

  const expired = resolveTrialState(
    {
      installedAt: new Date(now - 8 * DAY_MS).toISOString(),
      trialDays: 7,
      rawPlan: 'free',
    },
    now,
  );
  assert.equal(expired.isActiveTrial, false);
  assert.equal(expired.isExpired, true);
  assert.equal(expired.remainingMs, 0);

  const paid = resolveTrialState(
    {
      installedAt: new Date(now - 30 * DAY_MS).toISOString(),
      trialDays: 7,
      rawPlan: 'paid',
      billingStatus: 'active',
    },
    now,
  );
  assert.equal(paid.isPaid, true);
  assert.equal(paid.isExpired, false);
  assert.equal(paid.hasTrialWindow, false);
});

test('countdown formatters render days+hours+minutes+seconds and compact format', () => {
  const ms = 3 * DAY_MS + 4 * 3_600_000 + 5 * 60_000 + 9_000;
  assert.equal(formatCountdownLong(ms), '3 ngày 04 giờ 05 phút 09 giây');
  assert.equal(formatCountdownCompact(ms), 'Còn 3 ngày 4 giờ');

  const underDay = 2 * 3_600_000 + 7 * 60_000 + 4_000;
  assert.equal(formatCountdownLong(underDay), '02 giờ 07 phút 04 giây');
  assert.equal(formatCountdownCompact(underDay), 'Còn 02:07:04');
});

test('no stale zalo.me/f1genz link remains and /billing routes support straight to /guide', () => {
  const filesToCheck = [
    'public/huong-dan/index.html',
    'src/pages/contact/index.jsx',
    'src/pages/guide/index.jsx',
    'src/pages/dashboard/index.jsx',
    'src/pages/billing/index.jsx',
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(clientRoot, rel), 'utf8');
    assert.doesNotMatch(content, /zalo\.me\/f1genz/i, `${rel} must not contain stale zalo.me/f1genz`);
  }

  const huongDan = fs.readFileSync(path.join(clientRoot, 'public/huong-dan/index.html'), 'utf8');
  assert.match(huongDan, /https:\/\/zalo\.me\/0345641195/);

  const billing = fs.readFileSync(path.join(clientRoot, 'src/pages/billing/index.jsx'), 'utf8');
  assert.doesNotMatch(billing, /Liên hệ kích hoạt qua Zalo/i);
  assert.doesNotMatch(billing, /Gửi yêu cầu kích hoạt qua Email/i);
  assert.match(billing, /to="\/guide"/);
  assert.match(billing, /Hướng dẫn & Hỗ trợ/);
});
