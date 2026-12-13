const fs=require('fs'),path=require('path'),cp=require('child_process');
const root=path.resolve(__dirname,'..'), dist=path.join(root,'dist'), stage=path.join(dist,'cpanel-install');
fs.rmSync(dist,{recursive:true,force:true});fs.mkdirSync(stage,{recursive:true});
for(const f of ['server.js','package.json','package-lock.json','README.md','LICENSE','AGENTS.md','.htaccess']) if(fs.existsSync(path.join(root,f)))fs.copyFileSync(path.join(root,f),path.join(stage,f));
for(const d of ['docs','storage']) if(fs.existsSync(path.join(root,d)))fs.cpSync(path.join(root,d),path.join(stage,d),{recursive:true,filter:s=>!s.endsWith('config.json')&&!s.endsWith('session-secret')});
fs.mkdirSync(path.join(stage,'storage'),{recursive:true});
if(fs.existsSync(path.join(root,'node_modules')))fs.cpSync(path.join(root,'node_modules'),path.join(stage,'node_modules'),{recursive:true});
else {console.warn('node_modules not found: package is source-only; install dependencies via cPanel UI or run npm install before building for no-SSH upload.');}
cp.execFileSync('zip',['-qr',path.join(dist,'cpanel-install.zip'),'.'],{cwd:stage});
const installerZip=path.join(root,'ravansanj-cpanel-install.zip');
cp.execFileSync('zip',['-qr',installerZip,'.'],{cwd:stage});
const sourceStage=path.join(dist,'source');fs.mkdirSync(sourceStage,{recursive:true});
for(const f of ['server.js','package.json','package-lock.json','README.md','LICENSE','AGENTS.md','.htaccess','.gitignore'])if(fs.existsSync(path.join(root,f)))fs.copyFileSync(path.join(root,f),path.join(sourceStage,f));
for(const d of ['docs','scripts'])fs.cpSync(path.join(root,d),path.join(sourceStage,d),{recursive:true});
const sourceZip=path.join(root,'ravansanj-full-source.zip');cp.execFileSync('zip',['-qr',sourceZip,'.'],{cwd:sourceStage});
console.log(installerZip+'\\n'+sourceZip);
