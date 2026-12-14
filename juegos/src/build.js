// Une plantilla + three.min.js + game.js en un único HTML autocontenido.
// Uso: node juegos/src/build.js
const fs = require('fs'), path = require('path');
const d = __dirname;
let three = fs.readFileSync(path.join(d, 'three.min.js'), 'utf8');
three = three.replace(/^console\.warn\([^\n]*\),\n/, '!');        // quita el aviso de obsolescencia (conserva la IIFE)
const game = fs.readFileSync(path.join(d, 'game.js'), 'utf8');
const tpl = fs.readFileSync(path.join(d, 'template.html'), 'utf8');
const safe = s => s.replace(/<\/script/gi, '<\\/script');
const out = tpl.replace('/*THREE*/', () => safe(three)).replace('/*GAME*/', () => safe(game));
fs.writeFileSync(path.join(d, '..', 'ruinas-salvajes.html'), out);
console.log('ok', (out.length / 1024).toFixed(0) + ' KB');
