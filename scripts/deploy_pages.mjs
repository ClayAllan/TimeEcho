import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

const run = (cmd, cwd = rootDir) => {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
};

run('npm run verify');
run('npm run build');

const remoteUrl = execSync('git config --get remote.origin.url', { cwd: rootDir, encoding: 'utf8' }).trim();
if (!remoteUrl) {
  throw new Error('Missing git remote origin URL');
}

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'timeecho-pages-'));
try {
  copyDir(distDir, stage);
  fs.writeFileSync(path.join(stage, '.nojekyll'), '');
  run('git init -b gh-pages', stage);
  run('git add -A', stage);
  run('git commit -m "deploy: update GitHub Pages build"', stage);
  run(`git remote add origin ${remoteUrl}`, stage);
  run('git push --force origin gh-pages', stage);
  console.log('Deployed to GitHub Pages (gh-pages branch) successfully.');
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
