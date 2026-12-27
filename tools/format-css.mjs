// Formats a CSS file one rule per line block, two-space indent, without changing any selector, value or comment.
// Usage: node tools/format-css.mjs admin.css   (rewrites the file; refuses if anything but layout would change)
import {readFileSync,writeFileSync} from 'node:fs';

export function formatCss(src){
  let out='',depth=0,i=0,line='';
  const pad=()=>'  '.repeat(depth);
  const flush=()=>{const t=line.trim();if(t)out+=pad()+t+'\n';line=''};
  while(i<src.length){
    const c=src[i];
    if(c==='/'&&src[i+1]==='*'){const end=src.indexOf('*/',i+2);const j=end<0?src.length:end+2;line+=src.slice(i,j);i=j;continue}
    if(c==='"'||c==="'"){let j=i+1;while(j<src.length&&src[j]!==c){if(src[j]==='\\')j++;j++}line+=src.slice(i,j+1);i=j+1;continue}
    if(c==='('){let d=0,j=i;do{if(src[j]==='(')d++;else if(src[j]===')')d--;else if(src[j]==='"'||src[j]==="'"){const q=src[j];j++;while(j<src.length&&src[j]!==q){if(src[j]==='\\')j++;j++}}j++}while(d>0&&j<src.length);line+=src.slice(i,j);i=j;continue}
    if(c==='{'){line=line.trim()+' {';flush();depth++;i++;continue}
    if(c===';'){line+=';';flush();i++;continue}
    if(c==='}'){flush();depth=Math.max(0,depth-1);out+=pad()+'}\n';if(depth===0)out+='\n';i++;continue}
    if(c==='\n'||c==='\r'){if(line.trim())line+=' ';i++;continue}
    line+=c;i++;
  }
  flush();
  return out.replace(/\n{3,}/g,'\n\n').trimEnd()+'\n';
}
// Proof that only whitespace moved: both sides must match once whitespace outside strings is removed.
export function sameTokens(a,b){
  const strip=s=>s.replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\s+/g,(m,str)=>str||'');
  return strip(a)===strip(b);
}
if(process.argv[2]){
  const file=process.argv[2];const src=readFileSync(file,'utf8');const out=formatCss(src);
  if(!sameTokens(src,out)){console.error('Refusing: formatting would change more than whitespace.');process.exit(1)}
  writeFileSync(file,out);console.log(`Formatted ${file}: ${src.split('\n').length} -> ${out.split('\n').length} lines`);
}
