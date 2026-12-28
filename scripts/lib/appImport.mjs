import { orderMessages } from './keys.mjs';

/** Returns the messages that are non-empty strings */
function keepFilledMessages(messages) {
  return Object.fromEntries(Object.entries(messages).filter(([, value]) => typeof value === 'string' && value.trim() !== ''));
}

/** Returns an app language file merged over the stored one in required key order, with the app keys marked as reviewed */
export function mergeAppLanguage({ required, stored, app, reviewed = [] }) {
  const appMessages = keepFilledMessages(app);
  const messages = orderMessages(required, { ...keepFilledMessages(stored), ...appMessages });
  const reviewedKeys = new Set([...reviewed, ...Object.keys(appMessages)]);
  return { messages, reviewed: [...reviewedKeys].filter((key) => key in messages).sort() };
}
