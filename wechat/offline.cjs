const fs = require('fs')
const app = ['bank', 'sm2', 'core']
  .map((name) => {
    const js = fs
      .readFileSync(__dirname + '/app/' + name + '.js', 'utf8')
      .replace(/<\/script/gi, '<\\/script')
    return (
      'mods["./' +
      name +
      '"]=(function(){const module={exports:{}}, exports=module.exports;\n' +
      js +
      '\nreturn module.exports})();'
    )
  })
  .join('\n')
const html = fs
  .readFileSync(__dirname + '/offline.tpl', 'utf8')
  .replace('/*MODULES*/', () => app)
fs.writeFileSync(process.argv[2], html)
