import fs from 'node:fs';
import { Chess } from 'chess.js';

const source = fs.readFileSync(new URL('../src/data/openings.ts', import.meta.url), 'utf8');

// Extract variation blocks and their san moves cleanly
const variationRegex = /id:\s*'([^']+)'[\s\S]*?moves:\s*\[([\s\S]*?)\n\s*\],/g;
const sanRegex = /san:\s*'([^']+)'/g;

let match;
let totalVariations = 0;
let totalMoves = 0;

while ((match = variationRegex.exec(source)) !== null) {
  const [, variationId, movesBlock] = match;
  if (!variationId.includes('-')) continue;
  const chess = new Chess();
  let sanMatch;
  let moveCount = 0;

  while ((sanMatch = sanRegex.exec(movesBlock)) !== null) {
    const san = sanMatch[1];
    const result = chess.move(san);
    if (!result) {
      console.error(`ILLEGAL MOVE in variation "${variationId}" at ply ${moveCount + 1}: "${san}" (FEN: ${chess.fen()})`);
      process.exit(1);
    }
    moveCount += 1;
    totalMoves += 1;
  }

  if (moveCount === 0) {
    console.error(`EMPTY variation "${variationId}"`);
    process.exit(1);
  }
  totalVariations += 1;
}

if (totalVariations < 20) {
  console.error(`Expected at least 20 variations, verified only ${totalVariations}`);
  process.exit(1);
}

console.log(`Verified ${totalVariations} opening variations and ${totalMoves} legal chess moves!`);
