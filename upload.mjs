import {put,head} from "@vercel/blob";import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
const M=JSON.parse(readFileSync("manifest.json","utf8"));let ok=0,bad=0;const q=[...M];
async function w(){for(let m;(m=q.shift());){try{const b=readFileSync(m.file);await put(m.key,b,{access:"private",contentType:"image/jpeg",addRandomSuffix:false,allowOverwrite:true});const h=await head(m.key);if(h.size!==b.length)throw Error("size");ok++}catch(e){bad++;console.log("FAIL",m.file,e.message)}}}
await Promise.all([w(),w(),w(),w()]);console.log(`UPLOADED ${ok} FAILED ${bad}`);mkdirSync("out",{recursive:true});writeFileSync("out/index.html","done");if(bad)process.exit(1);
