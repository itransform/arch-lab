// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import {readFileSync} from 'node:fs';
export function report(all){const dist={};for(const q of all)dist[q.answer[0]]=(dist[q.answer[0]]||0)+1;
const longest=all.filter(q=>{const l=q.options.map(o=>o.length);return l['ABCD'.indexOf(q.answer[0])]===Math.max(...l)}).length;
return {total:all.length,dist,longestRatio:+(longest/all.length).toFixed(3),pending:all.filter(q=>q.reviewStatus==='pending').length,disputed:all.filter(q=>q.reviewStatus==='disputed').length};}
if(import.meta.url===`file://${process.argv[1]}`){const a=JSON.parse(readFileSync('content/questions.json','utf8')).questions;const b=JSON.parse(readFileSync('content/past-exam.json','utf8')).questions;console.log(JSON.stringify(report([...a,...b]),null,2));}
