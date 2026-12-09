'use strict';
// Checagem de build: verifica que os arquivos essenciais existem e o server.js
// tem sintaxe válida. Não há etapa de build de frontend (cliente vanilla).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const required = ['server.js', 'package.json', 'railway.json', 'Dockerfile', 'public/index.html', 'public/styles.css', 'public/js/app.js', 'public/assets/logo-bonito-transparente.jpg', 'public/assets/bonito-mapa.png'];
for (const f of required) {
  if (!fs.existsSync(path.join(root, f))) { console.error('FALTA:', f); process.exit(1); }
}
new (require('vm').Script)(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), { filename: 'server.js' });
console.log('build-check ok:', required.length, 'arquivos presentes, server.js com sintaxe válida.');
