// ArchLab Copyright (c) 2026 lutao. All rights reserved.
export function check(body){const need=['HEAD','全量','未验证','回退','可流转至'];return need.filter(k=>!body.includes(k));}
if(import.meta.url===`file://${process.argv[1]}`){const miss=check(process.argv[2]||'');console.log(miss.length?'missing:'+miss.join(','):'ok');process.exit(miss.length?1:0);}
