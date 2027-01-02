export interface ParsedTelegramSource {
  sourceRef: string;
  sourceMessageId: number | null;
  parsedFromLink: boolean;
  isPrivateChannel: boolean;
}

const PRIVATE_POST_LINK_RE =
  /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/c\/(\d+)(?:\/\d+)?\/(\d+)(?:[/?#].*)?$/i;
const PRIVATE_CHANNEL_LINK_RE =
  /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/c\/(\d+)(?:[/?#].*)?$/i;
const PUBLIC_POST_LINK_RE =
  /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{3,64})\/(\d+)(?:[/?#].*)?$/i;
const PUBLIC_CHANNEL_LINK_RE =
  /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{3,64})(?:[/?#].*)?$/i;

function toPrivateChannelId(rawDigits: string): string {
  const digits = rawDigits.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('100') && digits.length >= 12) {
    return `-${digits}`;
  }
  return `-100${digits}`;
}

/**
 * Normalizes a Telegram chat/channel identifier without ever double-prefixing `-100`.
 */
export function normalizeTelegramChatId(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  const privatePostMatch = trimmed.match(PRIVATE_POST_LINK_RE);
  if (privatePostMatch) {
    return toPrivateChannelId(privatePostMatch[1]);
  }

  const privateChanMatch = trimmed.match(PRIVATE_CHANNEL_LINK_RE);
  if (privateChanMatch) {
    return toPrivateChannelId(privateChanMatch[1]);
  }

  const publicPostMatch = trimmed.match(PUBLIC_POST_LINK_RE);
  if (publicPostMatch && publicPostMatch[1].toLowerCase() !== 'c') {
    return `@${publicPostMatch[1]}`;
  }

  const publicChanMatch = trimmed.match(PUBLIC_CHANNEL_LINK_RE);
  if (
    publicChanMatch &&
    publicChanMatch[1].toLowerCase() !== 'c' &&
    !publicChanMatch[1].startsWith('+')
  ) {
    return `@${publicChanMatch[1]}`;
  }

  // Collapse accidental double `-100` prefixes such as `-100-1004398589004`
  const doublePrefixMatch = trimmed.match(/^-100-100(\d+)$/);
  if (doublePrefixMatch) {
    return `-100${doublePrefixMatch[1]}`;
  }

  return trimmed;
}

/**
 * Converts a normalized chat ID into an integer for Telegram Bot API when safe, or keeps string.
 */
export function toTelegramChatIdValue(raw: string): number | string {
  const normalized = normalizeTelegramChatId(raw);
  if (/^-?\d+$/.test(normalized)) {
    const asNumber = Number(normalized);
    if (Number.isSafeInteger(asNumber)) {
      return asNumber;
    }
  }
  return normalized;
}

export function isPrivateChannelRef(raw: string): boolean {
  const normalized = normalizeTelegramChatId(raw);
  return /^-100\d+$/.test(normalized);
}

function parseLink(raw: string): { channelRef: string; messageId: number | null } | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  const privatePost = trimmed.match(PRIVATE_POST_LINK_RE);
  if (privatePost) {
    const msgId = Number(privatePost[2]);
    return {
      channelRef: toPrivateChannelId(privatePost[1]),
      messageId: Number.isInteger(msgId) && msgId > 0 ? msgId : null,
    };
  }

  const privateChan = trimmed.match(PRIVATE_CHANNEL_LINK_RE);
  if (privateChan) {
    return {
      channelRef: toPrivateChannelId(privateChan[1]),
      messageId: null,
    };
  }

  const publicPost = trimmed.match(PUBLIC_POST_LINK_RE);
  if (publicPost && publicPost[1].toLowerCase() !== 'c') {
    const msgId = Number(publicPost[2]);
    return {
      channelRef: `@${publicPost[1]}`,
      messageId: Number.isInteger(msgId) && msgId > 0 ? msgId : null,
    };
  }

  return null;
}

/**
 * Parses either raw `sourceRef` + numeric `sourceMessageId` OR Telegram post links
 * (e.g., `https://t.me/c/4398589004/12` or `https://t.me/channel/12`) into clean
 * `sourceRef` (`-1004398589004`) and `sourceMessageId` (`12`).
 */
export function parseTelegramSourceInput(
  sourceRefInput: string,
  sourceMessageIdInput?: string | number | null
): ParsedTelegramSource {
  const rawRef = (sourceRefInput || '').trim();
  const rawMsg =
    typeof sourceMessageIdInput === 'number'
      ? String(sourceMessageIdInput)
      : (sourceMessageIdInput || '').trim();

  const refLink = parseLink(rawRef);
  const msgLink = parseLink(rawMsg);

  let sourceRef = normalizeTelegramChatId(rawRef);
  let sourceMessageId: number | null = null;
  let parsedFromLink = false;

  if (refLink) {
    sourceRef = refLink.channelRef;
    if (refLink.messageId) {
      sourceMessageId = refLink.messageId;
    }
    parsedFromLink = true;
  }

  if (msgLink) {
    if (msgLink.channelRef) {
      sourceRef = msgLink.channelRef;
    }
    if (msgLink.messageId) {
      sourceMessageId = msgLink.messageId;
    }
    parsedFromLink = true;
  } else if (rawMsg) {
    const numericMatch = rawMsg.match(/^\d+$/);
    if (numericMatch) {
      const parsedNum = Number(rawMsg);
      if (Number.isInteger(parsedNum) && parsedNum > 0) {
        sourceMessageId = parsedNum;
      }
    }
  }

  return {
    sourceRef,
    sourceMessageId,
    parsedFromLink,
    isPrivateChannel: isPrivateChannelRef(sourceRef),
  };
}
