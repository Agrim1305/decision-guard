import { MATCHER_VERSION } from '../../src/matcher/index.js';

export function ping(payload) {
  console.log(`Payload: ${JSON.stringify(payload)}`);
  return `Decision Guard is alive. Matcher ${MATCHER_VERSION}. You said: ${payload.message}`;
}
