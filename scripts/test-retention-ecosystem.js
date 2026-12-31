import assert from 'node:assert/strict';
import { createFinance } from '../server/finance/index.js';
import { FinanceApiRouter } from '../server/finance/router.js';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✔ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✘ [FAIL] ${name}`);
    console.error(`    ${err?.stack || err}`);
    failed++;
  }
}

function makeHarness() {
  const finance = createFinance({
    dbFile: ':memory:',
    env: {
      NODE_ENV: 'test',
      DC_LEDGER_SECRET: 'test-retention-ledger-secret-32-chars!!',
      DC_STORE_MODE: 'sweepstakes',
      DC_SC_PLAY_ENABLED: 'true',
      DC_CORS_ORIGINS: 'http://localhost:5173',
    },
  });
  const router = new FinanceApiRouter({ finance });
  const req = async (method, path, { token = null, body = undefined, ip = '127.0.0.1' } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return router.handleRequest(method, path, headers, body !== undefined ? JSON.stringify(body) : '', {}, { ip });
  };
  return { finance, router, req };
}

async function registerPlayer(req, email, name, ip = '127.0.0.1') {
  const r = await req('POST', '/api/auth/register', {
    ip,
    body: { email, password: 'StrongPassword!2026', name, dob: '1990-05-15', state: 'TX', acceptTerms: true },
  });
  assert.equal(r.status, 200, `register ${email} failed: ${JSON.stringify(r.body)}`);
  return { user: r.body.user, token: r.body.token };
}

console.log('\n=======================================================================');
console.log('🌟 ROLLING WITH THE DOUGH — UNIFIED RETENTION & ENGAGEMENT TEST SUITE');
console.log('=======================================================================\n');

const { finance, req } = makeHarness();
const alice = await registerPlayer(req, 'alice@example.com', 'AliceRoller', '10.0.0.1');
const bob = await registerPlayer(req, 'bob@example.com', 'BobSpinner', '10.0.0.2');

// Create an ADMIN staff account directly via accounts service for RBAC tests
const adminUser = finance.accounts.createStaff({
  email: 'admin@rollingdough.test',
  password: 'AdminStrongPassword!2026',
  name: 'Lead Operator',
  role: 'ADMIN',
});
const adminLogin = await req('POST', '/api/auth/login', {
  ip: '10.0.0.9',
  body: { email: 'admin@rollingdough.test', password: 'AdminStrongPassword!2026' },
});
assert.equal(adminLogin.status, 200);
const adminToken = adminLogin.body.token;

await test('1. Unified Progression & Onboarding: non-wagering XP + zero reward duplication', async () => {
  const p1 = await req('GET', '/api/progression/profile', { token: alice.token });
  assert.equal(p1.status, 200);
  assert.ok(p1.body.profile.friendCode.startsWith('RWD-'));

  const balBefore = (await req('GET', '/api/balance', { token: alice.token })).body.balance.gc;

  const ob1 = await req('POST', '/api/progression/onboarding', {
    token: alice.token,
    body: { stepId: 'controls_rg', completed: true },
  });
  assert.equal(ob1.status, 200);
  assert.equal(ob1.body.onboardingCompleted, true);
  assert.equal(ob1.body.welcomeGrant.granted, true);
  assert.equal(ob1.body.balance.gc, balBefore + 500);

  // Re-submitting onboarding MUST NOT duplicate GC or XP
  const ob2 = await req('POST', '/api/progression/onboarding', {
    token: alice.token,
    body: { stepId: 'welcome', completed: true },
  });
  assert.equal(ob2.status, 200);
  assert.equal(ob2.body.welcomeGrant.duplicate, true);
  assert.equal(ob2.body.balance.gc, balBefore + 500);
});

await test('2. Achievements (Non-Wagering & Wagering): profile, RG limits, fairness verifier & single-claim guard', async () => {
  const upd = await req('POST', '/api/progression/profile', {
    token: alice.token,
    body: { displayAlias: 'QueenAlice', avatar: '🪷', motto: 'Fair & fun!' },
  });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.profile.displayAlias, 'QueenAlice');

  // Set Responsible Gaming limits -> unlocks non-wagering ach_rg_steward
  const rg = await req('POST', '/api/rg/limits', {
    token: alice.token,
    body: { dailyDepositLimitUsd: 50, sessionReminderMins: 30 },
  });
  assert.equal(rg.status, 200);

  const achList = await req('GET', '/api/achievements', { token: alice.token });
  assert.equal(achList.status, 200);
  const styled = achList.body.achievements.find((a) => a.id === 'ach_profile_styled');
  const rgSteward = achList.body.achievements.find((a) => a.id === 'ach_rg_steward');
  assert.equal(styled.claimable, true);
  assert.equal(rgSteward.claimable, true);

  // Claim ach_profile_styled once -> grants GC + XP + frame_sandstone_crest
  const c1 = await req('POST', '/api/achievements/ach_profile_styled/claim', { token: alice.token });
  assert.equal(c1.status, 200);
  assert.equal(c1.body.granted, true);
  assert.equal(c1.body.cosmeticUnlocked, true);

  // Second claim MUST fail with 409 REWARD_ALREADY_CLAIMED
  const c2 = await req('POST', '/api/achievements/ach_profile_styled/claim', { token: alice.token });
  assert.equal(c2.status, 409);
  assert.equal(c2.body.error.code, 'REWARD_ALREADY_CLAIMED');
});

await test('3. Centralized Reward Center: Daily Check-In, Promo Code, Weekly Participation & Immutability', async () => {
  const d1 = await req('POST', '/api/rewards/daily', { token: alice.token });
  assert.equal(d1.status, 200);
  assert.equal(d1.body.granted, true);
  const d2 = await req('POST', '/api/rewards/daily', { token: alice.token });
  assert.equal(d2.status, 409);

  // Promo code redemption (WELCOME2026) — 1x per user
  const pr1 = await req('POST', '/api/rewards/promo', { token: alice.token, body: { code: 'WELCOME2026' } });
  assert.equal(pr1.status, 200);
  assert.equal(pr1.body.granted, true);
  const pr2 = await req('POST', '/api/rewards/promo', { token: alice.token, body: { code: 'WELCOME2026' } });
  assert.equal(pr2.status, 409);

  // Verify append-only trigger on reward_grants
  let blockedUpdate = false;
  try {
    finance.db.run('UPDATE reward_grants SET gc_amount = 999999');
  } catch (e) {
    blockedUpdate = /append-only/i.test(String(e.message));
  }
  assert.equal(blockedUpdate, true, 'reward_grants UPDATE must be blocked by SQLite trigger');
});

await test('4. Server-Synced Collections (Relic Album): Spin shard accrual, Forge duplicate protection & Set Claim', async () => {
  // Execute 6 authoritative GC spins (never touches RNG integrity!)
  let lastSpinId = null;
  for (let i = 0; i < 6; i++) {
    finance.spins.lastSpin.clear();
    const sp = await req('POST', '/api/game/spin', {
      token: alice.token,
      ip: `10.1.0.${i + 1}`,
      body: { currency: 'GC', lines: 15, lineBet: 25, clientSeed: `retseed_${i}`, idempotencyKey: `ret_spin_${i}` },
    });
    assert.equal(sp.status, 200, `spin ${i} failed: ${JSON.stringify(sp.body)}`);
    lastSpinId = sp.body.spin.spinId;
  }

  // Rotate seed & verify provably-fair outcome -> also records non-wagering ach_fairness_verifier
  const rot = await req('POST', '/api/game/seed/rotate', { token: alice.token });
  assert.equal(rot.status, 200);
  const ver = await req('GET', `/api/game/verify/${lastSpinId}`, { token: alice.token });
  assert.equal(ver.status, 200);
  assert.equal(ver.body.verification.verifiable, true);
  assert.equal(ver.body.verification.valid, true);

  const col1 = await req('GET', '/api/collections', { token: alice.token });
  assert.equal(col1.status, 200);
  assert.ok(col1.body.collections.totalOwned >= 1, 'Expected at least 1 relic unlocked after 6 spins');
  assert.ok(col1.body.collections.shards > 0, 'Expected positive Sacred Shards');

  // Top up shards directly via weekly/daily/achievement or verify forge works cleanly
  finance.db.run('UPDATE player_collection_wallets SET shards = 500 WHERE user_id = ?', alice.user.id);
  const set1 = col1.body.collections.sets.find((s) => s.id === 'sands_of_dynasty');
  for (const item of set1.items) {
    if (!item.owned) {
      const fRes = await req('POST', '/api/collections/forge', { token: alice.token, body: { relicId: item.id } });
      assert.equal(fRes.status, 200);
    }
  }
  // Forging an already-owned relic MUST fail (409)
  const fDup = await req('POST', '/api/collections/forge', { token: alice.token, body: { relicId: 'emerald_scarab' } });
  assert.equal(fDup.status, 409);

  // Claim Set I completion reward once, verify second claim blocked
  const sc1 = await req('POST', '/api/collections/sands_of_dynasty/claim', { token: alice.token });
  assert.equal(sc1.status, 200);
  assert.equal(sc1.body.granted, true);
  const sc2 = await req('POST', '/api/collections/sands_of_dynasty/claim', { token: alice.token });
  assert.equal(sc2.status, 409);
});

await test('5. Modular Events, Community Challenge, Opt-In Leaderboard & Weekly Participation Claim', async () => {
  const evList = await req('GET', '/api/events', { token: alice.token });
  assert.equal(evList.status, 200);
  assert.ok(evList.body.events.length >= 5);

  const joinWeekend = await req('POST', '/api/events/evt_weekend_solar_surge/join', { token: alice.token });
  assert.equal(joinWeekend.status, 200);
  assert.equal(joinWeekend.body.event.joined, true);

  // Non-wagering community event contribution (+25 energy), 1x per day
  const contrib1 = await req('POST', '/api/events/evt_community_obelisk/contribute', { token: alice.token });
  assert.equal(contrib1.status, 200);
  assert.equal(contrib1.body.contributed, 25);
  const contrib2 = await req('POST', '/api/events/evt_community_obelisk/contribute', { token: alice.token });
  assert.equal(contrib2.status, 409);

  // Complete community goal and verify single claim
  finance.db.run("UPDATE events SET community_progress = community_goal WHERE id = 'evt_community_obelisk'");
  const cc1 = await req('POST', '/api/events/evt_community_obelisk/community/claim', { token: alice.token });
  assert.equal(cc1.status, 200);
  assert.equal(cc1.body.granted, true);
  const cc2 = await req('POST', '/api/events/evt_community_obelisk/community/claim', { token: alice.token });
  assert.equal(cc2.status, 409);

  // Weekly participation chest is now eligible (daily check-in + events + spins >= 100 pts)
  const w1 = await req('POST', '/api/rewards/weekly', { token: alice.token });
  assert.equal(w1.status, 200);
  assert.equal(w1.body.granted, true);
  const w2 = await req('POST', '/api/rewards/weekly', { token: alice.token });
  assert.equal(w2.status, 409);
});

await test('6. Social System: Friends, GC Cosmetic Gifting, Privacy Opt-Out & Moderated Lounge', async () => {
  const bobProfile = (await req('GET', '/api/progression/profile', { token: bob.token })).body.profile;
  const search = await req('GET', `/api/social/search?q=${encodeURIComponent(bobProfile.friendCode)}`, { token: alice.token });
  assert.equal(search.status, 200);
  assert.equal(search.body.players.length, 1);

  const fReq = await req('POST', '/api/social/friends/request', {
    token: alice.token,
    body: { target: bobProfile.friendCode },
  });
  assert.equal(fReq.status, 200);
  assert.equal(fReq.body.status, 'pending');

  const fAcc = await req('POST', `/api/social/friends/${fReq.body.friendshipId}/respond`, {
    token: bob.token,
    body: { action: 'accept' },
  });
  assert.equal(fAcc.status, 200);
  assert.equal(fAcc.body.status, 'accepted');

  // Send GC-only cosmetic gift (never touches SC!)
  const aliceScBefore = (await req('GET', '/api/balance', { token: alice.token })).body.balance.sc;
  const aliceGcBefore = (await req('GET', '/api/balance', { token: alice.token })).body.balance.gc;
  const gift = await req('POST', '/api/social/gifts', {
    token: alice.token,
    body: { recipientId: bob.user.id, cosmeticId: 'gift_golden_scarab_charm', note: 'Congrats!' },
  });
  assert.equal(gift.status, 200);
  assert.equal(gift.body.balance.gc, aliceGcBefore - 500);
  assert.equal(gift.body.balance.sc, aliceScBefore);

  // Privacy controls: Bob hides from leaderboards and disables cosmetic gifts
  await req('POST', '/api/progression/profile', {
    token: bob.token,
    body: { showOnLeaderboards: false, allowCosmeticGifts: false },
  });
  const lb = await req('GET', '/api/social/leaderboard', { token: alice.token });
  assert.equal(lb.status, 200);
  assert.equal(lb.body.standings.some((s) => s.alias === bobProfile.displayAlias), false);

  const blockedGift = await req('POST', '/api/social/gifts', {
    token: alice.token,
    body: { recipientId: bob.user.id, cosmeticId: 'gift_solar_bouquet' },
  });
  assert.equal(blockedGift.status, 403);

  // Moderated Community Lounge
  const goodCheer = await req('POST', '/api/social/messages', {
    token: alice.token,
    body: { messageType: 'cheer', cheerId: 'cheer_gl' },
  });
  assert.equal(goodCheer.status, 200);

  const badChat = await req('POST', '/api/social/messages', {
    token: alice.token,
    body: { messageType: 'text', body: 'Contact me at scammer@example.com for free hack' },
  });
  assert.equal(badChat.status, 400);
  assert.equal(badChat.body.error.code, 'MODERATION_BLOCKED');

  // 2 reports auto-flag a message into the staff moderation queue
  const rep1 = await req('POST', `/api/social/messages/${goodCheer.body.message.id}/report`, { token: bob.token });
  assert.equal(rep1.status, 200);
  const rep2 = await req('POST', `/api/social/messages/${goodCheer.body.message.id}/report`, { token: alice.token });
  assert.equal(rep2.status, 200);
  assert.equal(rep2.body.status, 'flagged');
});

await test('7. Ethical Player Lifecycle: Returning Player Break-Safety & Prohibited Copy Guardrails', async () => {
  // Simulate Bob returning after a 5-day break (zero progress erased!)
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
  finance.db.run(
    'UPDATE player_lifecycle SET last_active_date = ?, welcome_back_eligible = 0 WHERE user_id = ?',
    fiveDaysAgo, bob.user.id
  );
  const lc = await req('GET', '/api/lifecycle', { token: bob.token });
  assert.equal(lc.status, 200);
  assert.equal(lc.body.lifecycle.stage, 'returning');
  assert.equal(lc.body.lifecycle.welcomeBackEligible, true);

  // Claim Welcome Back gift once; second attempt rejected
  const wb1 = await req('POST', '/api/rewards/welcome-back', { token: bob.token });
  assert.equal(wb1.status, 200);
  assert.equal(wb1.body.granted, true);
  const wb2 = await req('POST', '/api/rewards/welcome-back', { token: bob.token });
  assert.equal(wb2.status, 400);

  // Ethical notification guardrail rejects guilt / urgency / loss-recovery copy
  for (const badBody of [
    'LAST CHANCE! Act now or lose everything!',
    "Don't break your streak — you missed out!",
    'Come back and win it back — chase your loss!',
  ]) {
    let blocked = false;
    try {
      finance.lifecycle.enqueueNotification(bob.user.id, { category: 'eventAlerts', title: 'Alert', body: badBody });
    } catch (e) {
      blocked = e.code === 'ETHICAL_POLICY_VIOLATION';
    }
    assert.equal(blocked, true, `Expected unethical copy to be rejected: ${badBody}`);
  }

  // User notification pause preference suppresses notifications
  await req('POST', '/api/lifecycle/notifications/prefs', { token: bob.token, body: { allPaused: true } });
  const suppressed = finance.lifecycle.enqueueNotification(bob.user.id, {
    category: 'eventAlerts',
    title: 'Weekend Festival Live',
    body: 'Join the community celebration whenever you feel like playing.',
  });
  assert.equal(suppressed.delivered, false);
  assert.equal(suppressed.reason, 'all_paused');
});

await test('8. Privacy-Conscious Analytics: Deduplication, PII Stripping, Opt-Out & Satisfaction Pulse', async () => {
  const ev1 = await req('POST', '/api/analytics/event', {
    token: alice.token,
    body: {
      eventId: 'dedup_evt_001',
      eventName: 'game_launch',
      category: 'lifecycle',
      platform: 'mobile' === 'mobile' ? 'ios' : 'web',
      props: { screen: 'cabinet', email: 'secret@example.com', ssn: '123-45-6789' },
    },
  });
  assert.equal(ev1.status, 200);
  assert.equal(ev1.body.recorded, true);

  // Duplicate eventId MUST NOT double-count
  const ev2 = await req('POST', '/api/analytics/event', {
    token: alice.token,
    body: { eventId: 'dedup_evt_001', eventName: 'game_launch' },
  });
  assert.equal(ev2.status, 200);
  assert.equal(ev2.body.duplicate, true);

  // Verify PII stripped from stored JSON
  const stored = finance.db.get("SELECT props_json FROM analytics_events WHERE event_id = 'dedup_evt_001'");
  assert.ok(!stored.props_json.includes('secret@example.com'));
  assert.ok(!stored.props_json.includes('123-45-6789'));

  // Analytics opt-out respected
  await req('POST', '/api/progression/profile', { token: bob.token, body: { analyticsOptIn: false } });
  const optedOut = await req('POST', '/api/analytics/event', {
    token: bob.token,
    body: { eventId: 'bob_optout_1', eventName: 'feature_view' },
  });
  assert.equal(optedOut.body.optedOut, true);

  // Explicit Player Satisfaction pulse (decoupled from session duration/spend)
  const fb = await req('POST', '/api/feedback', {
    token: alice.token,
    body: { rating: 5, category: 'fairness', comment: 'Love the transparent net-win indicators and Relic Album!' },
  });
  assert.equal(fb.status, 200);
  assert.equal(fb.body.feedback.rating, 5);
});

await test('9. Admin Controls: RBAC, Step-Up, RNG Config Immutability, Event/Promo CRUD & Audit Trail', async () => {
  // Player cannot access admin analytics or config
  const pDenied = await req('GET', '/api/admin/analytics/retention', { token: alice.token });
  assert.equal(pDenied.status, 403);

  // Admin can read retention & satisfaction dashboard
  const dash = await req('GET', '/api/admin/analytics/retention', { token: adminToken });
  assert.equal(dash.status, 200);
  assert.equal(dash.body.analytics.totals.registeredPlayers, 2);
  assert.equal(dash.body.analytics.satisfaction.averageRating, 5);
  assert.equal(dash.body.analytics.featureAdoption.activeFriendships, 1);
  assert.equal(dash.body.analytics.featureAdoption.cosmeticGiftsSent, 1);

  // Admin mutation requires step-up
  const noStepUp = await req('POST', '/api/admin/promos', {
    token: adminToken,
    body: { code: 'STEPUP1', title: 'Test', gcAmount: 500 },
  });
  assert.equal(noStepUp.status, 401);
  assert.equal(noStepUp.body.error.code, 'STEP_UP_REQUIRED');

  // Perform step-up
  const su = await req('POST', '/api/auth/step-up', {
    token: adminToken,
    ip: '10.0.0.9',
    body: { password: 'AdminStrongPassword!2026' },
  });
  assert.equal(su.status, 200);

  // Attempting to configure RNG/odds/RTP MUST be rejected!
  const rngBlocked = await req('POST', '/api/admin/config', {
    token: adminToken,
    body: { key: 'rng.custom_rtp', category: 'game', value: { rtp: 0.99 } },
  });
  assert.equal(rngBlocked.status, 403);
  assert.equal(rngBlocked.body.error.code, 'RNG_CONFIG_PROHIBITED');

  // Valid non-RNG reward config succeeds and is audited
  const cfgOk = await req('POST', '/api/admin/config', {
    token: adminToken,
    body: { key: 'rewards.daily', category: 'rewards', value: { baseGc: 900, baseXp: 70, baseShards: 30 } },
  });
  assert.equal(cfgOk.status, 200);

  // Admin creates custom promo code & Bob redeems it cleanly
  const newPromo = await req('POST', '/api/admin/promos', {
    token: adminToken,
    body: { code: 'PARTNER26', title: 'Partner Launch Gift', gcAmount: 1200, xpAmount: 80, maxRedemptions: 100 },
  });
  assert.equal(newPromo.status, 200);

  const bobRedeem = await req('POST', '/api/rewards/promo', { token: bob.token, body: { code: 'PARTNER26' } });
  assert.equal(bobRedeem.status, 200);
  assert.equal(bobRedeem.body.granted, true);

  // Admin rejects unethical event copy
  const badEv = await req('POST', '/api/admin/events', {
    token: adminToken,
    body: { type: 'weekend', title: 'LAST CHANCE! Win it back now!', status: 'active' },
  });
  assert.equal(badEv.status, 400);
  assert.equal(badEv.body.error.code, 'ETHICAL_COPY_VIOLATION');

  // Admin approves/removes flagged community message
  const flagged = await req('GET', '/api/admin/community/flagged', { token: adminToken });
  assert.equal(flagged.status, 200);
  assert.ok(flagged.body.messages.length >= 1);
  const modRes = await req('POST', `/api/admin/community/${flagged.body.messages[0].id}/moderate`, {
    token: adminToken,
    body: { status: 'approved' },
  });
  assert.equal(modRes.status, 200);
  assert.equal(modRes.body.moderationStatus, 'approved');
});

await test('10. Single Authoritative Double-Entry Ledger & Audit Chain Reconciliation (Zero Drift)', async () => {
  const recon = finance.admin.reconciliation();
  assert.equal(recon.ok, true, `Reconciliation failed: ${JSON.stringify(recon)}`);
  assert.equal(recon.ledgerChain.valid, true);
  assert.equal(recon.wallets.ok, true);
  assert.equal(recon.auditChain.valid, true);
  assert.equal(recon.trialBalance.balanced, true);
});

console.log('\n=======================================================================');
console.log(`RETENTION ECOSYSTEM TESTS: ${passed} passed, ${failed} failed`);
console.log('=======================================================================\n');

if (failed > 0) process.exit(1);
