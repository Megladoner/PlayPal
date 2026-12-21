import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourceDir = path.join(rootDir, 'node_modules', 'stockfish');
const targetDir = path.join(rootDir, 'public', 'stockfish');

const filesToCopy = [
  { src: path.join(sourceDir, 'bin', 'stockfish-19-lite-single.js'), dest: 'stockfish-19-lite-single.js' },
  { src: path.join(sourceDir, 'bin', 'stockfish-19-lite-single.wasm'), dest: 'stockfish-19-lite-single.wasm' },
  { src: path.join(sourceDir, 'Copying.txt'), dest: 'Copying.txt' },
];

fs.mkdirSync(targetDir, { recursive: true });

for (const file of filesToCopy) {
  if (!fs.existsSync(file.src)) {
    throw new Error(`Missing required Stockfish file: ${file.src}`);
  }
  fs.copyFileSync(file.src, path.join(targetDir, file.dest));
}

console.log(`Copied ${filesToCopy.length} Stockfish files to public/stockfish/`);
