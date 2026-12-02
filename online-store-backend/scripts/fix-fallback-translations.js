const fs = require('fs');
const path = require('path');
const { CLI_SYMBOLS } = require('../src/utils/cliSymbols');

function walkDir(dir, callback) {
  const files = fs.readdirSync(dir);
  
  files.forEach(file => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    
    if (stat.isDirectory()) {
      walkDir(filePath, callback);
    } else if (file.endsWith('.tsx')) {
      callback(filePath);
    }
  });
}

const adminDir = 'online-store-frontend/src/pages/admin';

if (!fs.existsSync(adminDir)) {
  console.error(`Directory not found: ${adminDir}`);
  process.exit(1);
}

let fixedCount = 0;

walkDir(adminDir, (filePath) => {
  let content = fs.readFileSync(filePath, 'utf8');
  const originalContent = content;
  
  // Bỏ đối số dự phòng khỏi t('key', fallback), giữ lại lời gọi t('key').
  // Hỗ trợ đối số dự phòng đặt trong dấu nháy đơn, nháy kép hoặc backtick.
  content = content.replace(/t\(['"]([^'"]+)['"]\s*,\s*(?:`[^`]*`|'[^']*'|"[^"]*"|\$\{[^}]+\}|\$\{[^}]+\}(?:`[^`]*`|'[^']*'|"[^"]*"))\)/g, "t('$1')");
  
  if (content !== originalContent) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log(`${CLI_SYMBOLS.check} Fixed: ${path.relative(process.cwd(), filePath)}`);
    fixedCount++;
  }
});

console.log(`\n${CLI_SYMBOLS.check} Fixed ${fixedCount} files!`);
