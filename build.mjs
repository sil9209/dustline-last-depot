import {mkdir, readFile, writeFile, copyFile} from 'node:fs/promises';
const html = await readFile('page.html', 'utf8');
const script = await readFile('client.js', 'utf8');
const css = await readFile('style.css', 'utf8');
const publicPage = html.replace('<!-- STYLE -->', () => '<style>'+css+'</style>').replace('<!-- SCRIPT -->', () => '<script type="module">'+script+'</script>');
let art;
try {
  art = (await readFile('cards.webp')).toString('base64');
} catch (error) {
  if(error.code !== 'ENOENT') throw error;
  art = (await readFile('cards.b64', 'utf8')).trim();
}
const game = await readFile('game.js', 'utf8');
const train = (await readFile('train.b64','utf8')).trim();
const logo = (await readFile('logo.b64','utf8')).trim();
const api = await readFile('worker.js', 'utf8');
await mkdir('dist/server', {recursive:true});
await mkdir('dist/.openai', {recursive:true});
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
await writeFile('dist/server/index.js', 'const page='+JSON.stringify(publicPage)+';\nconst art='+JSON.stringify(art)+';\nconst train='+JSON.stringify(train)+';\nconst logo='+JSON.stringify(logo)+';\n'+game+'\n'+api);
