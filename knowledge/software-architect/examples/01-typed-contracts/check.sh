#!/usr/bin/env bash
# 1) src/ must type-check clean. 2) must-fail/ must produce exactly the expected errors.
set -u
cd "$(dirname "$0")"
TSC="npx --no-install tsc"
$TSC -p tsconfig.json && echo "PASS src type-checks" || { echo "FAIL src"; exit 1; }
out="$($TSC -p must-fail/tsconfig.json 2>&1)"; code=$?
echo "$out" | sed 's/^/    /'
[ $code -ne 0 ] || { echo "FAIL must-fail compiled"; exit 1; }
for e in TS2532 TS18047 TS2741 TS1294; do
  echo "$out" | grep -q "$e" && echo "PASS caught $e" || { echo "FAIL missing $e"; exit 1; }
done
node --input-type=module -e "
  import { parseChatRequest } from './src/types/contracts.ts';
  const ok = parseChatRequest({ conversationId: 'abcd1234', text: 'hi' });
  let threw = 0; for (const b of [null, {}, { conversationId: 'x', text: 'hi' }, { conversationId: 'abcd1234', text: '' }, { conversationId: 'abcd1234', text: 'a'.repeat(8001) }])
    { try { parseChatRequest(b); } catch { threw++; } }
  if (ok.text !== 'hi' || threw !== 5) { console.log('FAIL runtime guard'); process.exit(1); }
  console.log('PASS runtime guard (1 accepted, 5 rejected)');"
