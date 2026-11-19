import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const protocol=fs.readFileSync(path.join(root,'protocol.mjs'),'utf8').replace(/^export /gm,'').replace(/^import .*;\r?\n/gm,'');
const highlight=fs.readFileSync(path.join(root,'highlight.mjs'),'utf8').replace(/^export /gm,'');
const source=fs.readFileSync(path.join(root,'client-source.cjs'),'utf8');
const study=fs.readFileSync(path.join(root,'study-client.cjs'),'utf8');
const style=fs.readFileSync(path.join(root,'style-client.cjs'),'utf8');
if(source.split('__PROTOCOL__').length!==2)throw new Error('Exactly one protocol marker is required');
if(source.split('__STUDY_CLIENT__').length!==2)throw new Error('Exactly one study UI marker is required');
if(source.split('__STYLE_CLIENT__').length!==2)throw new Error('Exactly one style UI marker is required');
const body=source.replace('__PROTOCOL__',protocol).replace('__HIGHLIGHT__',highlight).replace('__STUDY_CLIENT__',study).replace('__STYLE_CLIENT__',style);
const output='window.__ModuleLoader__.load({id:"dsh-plugin-teacher-inline",factory:function(require){var module={exports:{}};var exports=module.exports;\n'+body+'\nreturn module.exports;}});';
const target=path.join(root,'lib','client.js');
if(process.argv.includes('--check')){
 if(fs.readFileSync(target,'utf8')!==output)throw new Error('Browser artifact differs from shared sources; run npm run build');
 console.log('Browser artifact matches shared protocol and client source.');
}else{fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,output);console.log('Built lib/client.js');}
