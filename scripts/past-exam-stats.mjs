// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import {readFileSync} from 'node:fs';
export function stats(qs){const by={};for(const q of qs){const k=`${q.examYear}-${q.examSession}`;by[k]=(by[k]||0)+1;}
return {total:qs.length,bySession:by,approved:qs.filter(q=>q.reviewStatus==='approved').length,disputed:qs.filter(q=>q.reviewStatus==='disputed').length,unclassified:qs.filter(q=>!q.kpSlug).length,missingImage:qs.filter(q=>!q.imageRef).length,shortExplanation:qs.filter(q=>(q.explanation||'').length<20).length};}
if(import.meta.url===`file://${process.argv[1]}`){const qs=JSON.parse(readFileSync('content/past-exam.json','utf8')).questions;console.log(JSON.stringify(stats(qs),null,2));}
