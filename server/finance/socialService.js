import {
  COSMETIC_BY_ID,
  MODERATION_BLOCKED_PATTERNS,
  SAFE_COMMUNITY_CHEERS,
} from '../../src/config/retentionEcosystemConfig.js';
import { getDynastyTierForLevel } from '../../src/config/economyConfig.js';
import { bad, conflict, forbidden, newId, notFound, nowIso } from './ledger.js';

function safeJson(raw, fallback) {
  try {
    const parsed = JSON.parse(raw || '');
    return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Privacy-Respecting Social & Community Service (`SocialService`).
 *
 * Features:
 *  - Public/friends/private Player Profiles (never leaks email, DOB, or balances)
 *  - Mutual Friends system (friend code lookup, request, accept, decline, block, remove)
 *  - Sweepstakes-Safe Cosmetic Gifting (GC-only non-monetary gifts; zero SC transfers)
 *  - Opt-In Fair-Play Community Leaderboard
 *  - Moderated Community Lounge (safe temple cheers + automated profanity/scam/PII filter + reporting)
 */
export class SocialService {
  constructor({ db, ledger, accounts, progression, audit, config }) {
    Object.assign(this, { db, ledger, accounts, progression, audit, config });
  }

  _publicProfileCard(userId) {
    const p = this.db.get('SELECT * FROM player_profiles WHERE user_id = ?', userId);
    if (!p) return null;
    const gs = this.db.get('SELECT vip_level, vip_xp FROM player_game_state WHERE user_id = ?', userId);
    const tier = getDynastyTierForLevel(gs?.vip_level || 1);
    return {
      userId: p.user_id,
      alias: p.display_alias,
      friendCode: p.friend_code,
      avatar: p.avatar,
      motto: p.profile_visibility === 'private' ? '' : p.motto,
      equippedFrame: p.equipped_frame,
      equippedTheme: p.equipped_theme,
      level: gs?.vip_level || 1,
      tierName: tier.name,
      tierBadge: tier.badgeIcon,
      allowCosmeticGifts: Boolean(p.allow_cosmetic_gifts),
    };
  }

  findPlayerByCodeOrAlias(viewer, query) {
    const q = String(query || '').trim();
    if (q.length < 2) throw bad('QUERY_TOO_SHORT', 'Enter a friend code (e.g. EGY-XXXXXX) or alias.');
    this.progression.ensureProfile(viewer);
    const upper = q.toUpperCase();
    const rows = this.db.all(
      `SELECT user_id FROM player_profiles
       WHERE user_id != ?
         AND (UPPER(friend_code) = ? OR (profile_visibility != 'private' AND LOWER(display_alias) LIKE LOWER(?)))
       LIMIT 10`,
      viewer.id, upper, `%${q}%`
    );
    return rows.map((r) => this._publicProfileCard(r.user_id)).filter(Boolean);
  }

  sendFriendRequest(user, targetIdentifier) {
    this.progression.ensureProfile(user);
    const raw = String(targetIdentifier || '').trim();
    if (!raw) throw bad('TARGET_REQUIRED', 'Friend code or player ID required.');

    const targetProfile = this.db.get(
      'SELECT * FROM player_profiles WHERE user_id = ? OR UPPER(friend_code) = ?',
      raw, raw.toUpperCase()
    );
    if (!targetProfile) throw notFound('PLAYER_NOT_FOUND', 'Player not found. Check the friend code and try again.');
    if (targetProfile.user_id === user.id) throw bad('SELF_FRIEND', 'You cannot send a friend request to yourself.');
    if (!targetProfile.allow_friend_requests) {
      throw forbidden('FRIEND_REQUESTS_DISABLED', 'This player has disabled incoming friend requests in Privacy Controls.');
    }

    return this.db.tx(() => {
      const existing = this.db.get(
        `SELECT * FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
        user.id, targetProfile.user_id, targetProfile.user_id, user.id
      );
      if (existing) {
        if (existing.status === 'blocked') throw forbidden('BLOCKED', 'Unable to send a friend request to this player.');
        if (existing.status === 'accepted') throw conflict('ALREADY_FRIENDS', 'You are already friends with this player.');
        if (existing.status === 'pending') throw conflict('REQUEST_PENDING', 'A friend request is already pending.');
        // Re-open declined request
        this.db.run(
          "UPDATE friendships SET requester_id = ?, addressee_id = ?, status = 'pending', updated_at = ? WHERE id = ?",
          user.id, targetProfile.user_id, nowIso(), existing.id
        );
        return { friendshipId: existing.id, status: 'pending', target: this._publicProfileCard(targetProfile.user_id) };
      }

      const id = newId('frd');
      const now = nowIso();
      this.db.run(
        `INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, updated_at)
         VALUES (?,?,?,'pending',?,?)`,
        id, user.id, targetProfile.user_id, now, now
      );
      return { friendshipId: id, status: 'pending', target: this._publicProfileCard(targetProfile.user_id) };
    });
  }

  respondFriendRequest(user, friendshipId, action) {
    const act = String(action || '').toLowerCase();
    if (!['accept', 'decline', 'block'].includes(act)) {
      throw bad('INVALID_ACTION', 'Action must be accept, decline, or block.');
    }
    return this.db.tx(() => {
      const row = this.db.get('SELECT * FROM friendships WHERE id = ?', String(friendshipId || ''));
      if (!row) throw notFound('REQUEST_NOT_FOUND', 'Friend request not found.');
      if (row.addressee_id !== user.id && row.requester_id !== user.id) {
        throw forbidden('FORBIDDEN', 'Not authorized to update this friendship.');
      }
      if (act === 'accept' && row.addressee_id !== user.id) {
        throw forbidden('FORBIDDEN', 'Only the recipient can accept a friend request.');
      }
      const nextStatus = act === 'accept' ? 'accepted' : act === 'decline' ? 'declined' : 'blocked';
      this.db.run('UPDATE friendships SET status = ?, updated_at = ? WHERE id = ?', nextStatus, nowIso(), row.id);

      if (nextStatus === 'accepted') {
        this.progression.recordAchievementMetric(row.requester_id, 'friends_count', 1, { mode: 'inc' });
        this.progression.recordAchievementMetric(row.addressee_id, 'friends_count', 1, { mode: 'inc' });
      }
      return { friendshipId: row.id, status: nextStatus, friends: this.getFriendsOverview(user) };
    });
  }

  removeFriend(user, friendshipId) {
    return this.db.tx(() => {
      const row = this.db.get('SELECT * FROM friendships WHERE id = ?', String(friendshipId || ''));
      if (!row) throw notFound('NOT_FOUND', 'Friendship not found.');
      if (row.requester_id !== user.id && row.addressee_id !== user.id) {
        throw forbidden('FORBIDDEN', 'Not authorized.');
      }
      this.db.run('DELETE FROM friendships WHERE id = ?', row.id);
      return { removed: true, friends: this.getFriendsOverview(user) };
    });
  }

  getFriendsOverview(user) {
    this.progression.ensureProfile(user);
    const rows = this.db.all(
      `SELECT * FROM friendships WHERE (requester_id = ? OR addressee_id = ?) AND status IN ('accepted','pending') ORDER BY updated_at DESC`,
      user.id, user.id
    );
    const friends = [];
    const incomingRequests = [];
    const outgoingRequests = [];

    for (const r of rows) {
      const otherId = r.requester_id === user.id ? r.addressee_id : r.requester_id;
      const card = this._publicProfileCard(otherId);
      if (!card) continue;
      if (r.status === 'accepted') {
        friends.push({ friendshipId: r.id, ...card, since: r.updated_at });
      } else if (r.addressee_id === user.id) {
        incomingRequests.push({ friendshipId: r.id, ...card, requestedAt: r.created_at });
      } else {
        outgoingRequests.push({ friendshipId: r.id, ...card, requestedAt: r.created_at });
      }
    }

    const receivedGifts = this.db.all(
      `SELECT g.*, p.display_alias sender_alias, p.avatar sender_avatar
       FROM cosmetic_gifts g
       LEFT JOIN player_profiles p ON p.user_id = g.sender_id
       WHERE g.recipient_id = ?
       ORDER BY g.created_at DESC LIMIT 20`,
      user.id
    ).map((g) => ({
      ...g,
      cosmeticName: COSMETIC_BY_ID[g.cosmetic_id]?.name || g.cosmetic_id,
    }));

    return { friends, incomingRequests, outgoingRequests, receivedGifts };
  }

  /**
   * Sweepstakes-Safe Cosmetic Gifting:
   *  - Strictly non-monetary GC cosmetic items (never transfers SC or redeemable value).
   *  - Debits sender via Ledger (`COSMETIC_GIFT_GC`), grants cosmetic to recipient profile.
   *  - Prevents self-gifting, honors recipient `allow_cosmetic_gifts`, and blocks blocked pairs.
   */
  sendCosmeticGift(user, { recipientId, cosmeticId, note = '' } = {}) {
    this.progression.ensureProfile(user);
    const recId = String(recipientId || '').trim();
    const itemId = String(cosmeticId || '').trim();
    const item = COSMETIC_BY_ID[itemId];
    if (!item || !item.giftable) throw bad('NOT_GIFTABLE', 'This cosmetic item is not available for gifting.');
    if (!recId || recId === user.id) throw bad('INVALID_RECIPIENT', 'Choose a valid friend to gift.');

    const recProfile = this.db.get('SELECT * FROM player_profiles WHERE user_id = ?', recId);
    if (!recProfile) throw notFound('PLAYER_NOT_FOUND', 'Recipient not found.');
    if (!recProfile.allow_cosmetic_gifts) {
      throw forbidden('GIFTS_DISABLED', 'This player has opted out of receiving cosmetic gifts.');
    }

    const cleanNote = String(note || '').replace(/[<>]/g, '').trim().slice(0, 100);
    if (cleanNote && MODERATION_BLOCKED_PATTERNS.some((re) => re.test(cleanNote))) {
      throw bad('MODERATION_BLOCKED', 'Gift note contains prohibited text. Please keep messages friendly.');
    }

    return this.db.tx(() => {
      const relation = this.db.get(
        `SELECT status FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
        user.id, recId, recId, user.id
      );
      if (relation?.status === 'blocked') throw forbidden('BLOCKED', 'Cannot send gifts to this player.');
      if (relation?.status !== 'accepted') {
        throw forbidden('FRIENDS_ONLY', 'Cosmetic gifts can only be sent to accepted friends.');
      }

      const giftId = newId('gift');
      const costGc = Math.max(0, Math.floor(Number(item.costGc) || 500));
      if (costGc > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'COSMETIC_GIFT_GC',
          currency: 'GC',
          amount: -costGc,
          idempotencyKey: `cosmetic_gift:${giftId}`,
          refType: 'cosmetic_gift',
          refId: giftId,
          metadata: { recipientId: recId, cosmeticId: itemId },
        });
      }

      const recOwned = safeJson(recProfile.owned_cosmetics_json, ['theme_royal_gold', 'frame_classic']);
      if (!recOwned.includes(itemId)) {
        recOwned.push(itemId);
        this.db.run(
          'UPDATE player_profiles SET owned_cosmetics_json = ?, updated_at = ? WHERE user_id = ?',
          JSON.stringify(recOwned), nowIso(), recId
        );
      }

      const now = nowIso();
      this.db.run(
        `INSERT INTO cosmetic_gifts (id, sender_id, recipient_id, cosmetic_id, gc_cost, note, status, created_at, accepted_at)
         VALUES (?,?,?,?,?,?, 'accepted', ?, ?)`,
        giftId, user.id, recId, itemId, costGc, cleanNote, now, now
      );

      this.progression.recordAchievementMetric(user.id, 'gifts_sent', 1, { mode: 'inc' });
      this.audit.record({
        actorId: user.id,
        actorRole: user.role || 'PLAYER',
        action: 'COSMETIC_GIFT_SENT',
        targetType: 'cosmetic_gift',
        targetId: giftId,
        details: { recipientId: recId, cosmeticId: itemId, costGc },
      });

      return {
        gift: { id: giftId, recipientId: recId, cosmeticId: itemId, cosmeticName: item.name, costGc, note: cleanNote },
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Moderated Community Lounge — supports safe temple cheers & filtered short messages.
   */
  listCommunityMessages(channel = 'temple_lounge', limit = 30) {
    const ch = String(channel || 'temple_lounge').replace(/[^a-z0-9_-]/gi, '').slice(0, 32) || 'temple_lounge';
    const lim = Math.min(50, Math.max(1, Number(limit) || 30));
    const rows = this.db.all(
      `SELECT id, channel, author_alias, author_avatar, message_type, body, created_at
       FROM community_messages
       WHERE channel = ? AND moderation_status = 'approved'
       ORDER BY created_at DESC LIMIT ?`,
      ch, lim
    );
    return { channel: ch, safeCheers: SAFE_COMMUNITY_CHEERS, messages: rows.reverse() };
  }

  postCommunityMessage(user, { channel = 'temple_lounge', messageType = 'cheer', cheerId = null, body = '' } = {}) {
    const profile = this.progression.ensureProfile(user);
    const ch = String(channel || 'temple_lounge').replace(/[^a-z0-9_-]/gi, '').slice(0, 32) || 'temple_lounge';
    const type = ['emote', 'cheer', 'text'].includes(messageType) ? messageType : 'cheer';

    let finalBody = '';
    if (type === 'cheer' || type === 'emote') {
      const preset = SAFE_COMMUNITY_CHEERS.find((c) => c.id === cheerId);
      if (!preset) throw bad('INVALID_CHEER', 'Select a valid temple cheer.');
      finalBody = `${preset.icon} ${preset.label}`;
    } else {
      finalBody = String(body || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
      if (finalBody.length < 2 || finalBody.length > 160) {
        throw bad('INVALID_MESSAGE', 'Messages must be between 2 and 160 characters.');
      }
      if (MODERATION_BLOCKED_PATTERNS.some((re) => re.test(finalBody))) {
        throw bad('MODERATION_BLOCKED', 'Message blocked by automated community safety filter (no profanity, scams, or personal info).');
      }
    }

    return this.db.tx(() => {
      const id = newId('msg');
      const now = nowIso();
      this.db.run(
        `INSERT INTO community_messages (id, channel, user_id, author_alias, author_avatar, message_type, body, moderation_status, reports_count, created_at)
         VALUES (?,?,?,?,?,?,?,'approved',0,?)`,
        id, ch, user.id, profile.display_alias, profile.avatar, type, finalBody, now
      );
      this.progression.recordAchievementMetric(user.id, 'community_cheers', 1, { mode: 'inc' });
      return {
        message: { id, channel: ch, author_alias: profile.display_alias, author_avatar: profile.avatar, message_type: type, body: finalBody, created_at: now },
      };
    });
  }

  reportCommunityMessage(user, messageId) {
    const id = String(messageId || '').trim();
    const row = this.db.get('SELECT * FROM community_messages WHERE id = ?', id);
    if (!row) throw notFound('MESSAGE_NOT_FOUND', 'Message not found.');
    const nextReports = (row.reports_count || 0) + 1;
    const nextStatus = nextReports >= 2 ? 'flagged' : row.moderation_status;
    this.db.run(
      'UPDATE community_messages SET reports_count = ?, moderation_status = ? WHERE id = ?',
      nextReports, nextStatus, id
    );
    this.audit.record({
      actorId: user.id,
      actorRole: user.role || 'PLAYER',
      action: 'COMMUNITY_MESSAGE_REPORTED',
      targetType: 'community_message',
      targetId: id,
      details: { reportsCount: nextReports, status: nextStatus },
    });
    return { reported: true, status: nextStatus };
  }

  /**
   * Global Opt-In Community Leaderboard (strictly excludes players with show_on_leaderboards = 0).
   */
  getCommunityLeaderboard(viewerUserId = null, limit = 25) {
    const lim = Math.min(50, Math.max(1, Number(limit) || 25));
    const rows = this.db.all(
      `SELECT p.user_id, p.display_alias, p.avatar, p.equipped_frame,
              COALESCE(gs.vip_xp, 0) vip_xp, COALESCE(gs.vip_level, 1) vip_level,
              p.participation_xp
       FROM player_profiles p
       LEFT JOIN player_game_state gs ON gs.user_id = p.user_id
       WHERE p.show_on_leaderboards = 1
       ORDER BY COALESCE(gs.vip_xp, 0) DESC, p.updated_at ASC
       LIMIT ?`,
      lim
    );
    return rows.map((r, idx) => {
      const tier = getDynastyTierForLevel(r.vip_level || 1);
      return {
        rank: idx + 1,
        alias: r.display_alias,
        avatar: r.avatar,
        frame: r.equipped_frame,
        level: r.vip_level || 1,
        xp: r.vip_xp || 0,
        participationXp: r.participation_xp || 0,
        tierName: tier.name,
        tierBadge: tier.badgeIcon,
        isSelf: Boolean(viewerUserId && r.user_id === viewerUserId),
      };
    });
  }
}
