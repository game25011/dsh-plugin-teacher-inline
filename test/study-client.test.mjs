import fs from 'node:fs';import vm from 'node:vm';import {test} from 'node:test';import assert from 'node:assert/strict';
const api=vm.createContext({});vm.runInContext(fs.readFileSync(new URL('../study-client.cjs',import.meta.url),'utf8'),api);
const preview={source:{title:'Test book',nodeLabel:'One section',pages:[{page:2},{page:3}],pdfPath:'/private/book.pdf',bookId:'private-id'},prompt:'Necessary source and selected course context.'};
test('lesson heading has only visible selection and user intent, while preserving the material request',()=>{
 const text=api.encodeStudyRequest(preview,'Learn this section','Go slowly'),heading=api.parseStudyRequest(text);
 assert.deepEqual(JSON.parse(JSON.stringify(heading)),{title:'Test book',nodeLabel:'One section',pages:[2,3],goal:'Learn this section',time:'Go slowly'});
 assert.equal(text.endsWith(preview.prompt),true);assert.doesNotMatch(text,/private-id|private\/book/);
});
test('malformed or oversized lesson headings remain ordinary messages',()=>{
 assert.equal(api.parseStudyRequest('ordinary question'),null);
 assert.equal(api.parseStudyRequest('<teacher-study version="1">\n{}\n</teacher-study>\n\nbody'),null);
 assert.equal(api.parseStudyRequest(api.encodeStudyRequest(preview,'x'.repeat(1001),'')),null);
});
test('a follow-up summary preserves book position and intent without copying the long profile',()=>{
 const full={...preview,prompt:'PRIVATE_PROFILE '.repeat(2000)};
 const heading=api.parseStudyRequest(api.encodeStudyRequest(full,'Clarify the definition',''));
 const summary=api.studyRequestSummary(heading);
 assert.match(summary,/Test book/);assert.match(summary,/PDF第2–3页/);assert.match(summary,/Clarify the definition/);
 assert.doesNotMatch(summary,/PRIVATE_PROFILE|private-id|private\/book/);assert.ok(summary.length<1000);
});


test('feedback menu creates a bounded local question and a faster pace is not a mastery claim',()=>{
 const text=api.teachingFeedbackQuestion('slower');assert.match(text,/所选这一步/);assert.match(text,/先不要推进/);
 assert.match(api.teachingFeedbackQuestion('faster'),/不代表我已独立掌握/);
 assert.doesNotMatch(text,/PRIVATE_PROFILE|bookId|teacher-study:selection/);
 assert.throws(()=>api.teachingFeedbackQuestion('unknown'));
});
test('new textbook messages have a readable title and old envelopes remain readable',()=>{
 const encoded=api.encodeStudyRequest(preview,'Goal','Slowly');assert.match(encoded,/^教材自习：Test book\n/);
 const legacy=encoded.slice(encoded.indexOf('\n')+1);
 assert.deepEqual(JSON.parse(JSON.stringify(api.parseStudyRequest(encoded))),JSON.parse(JSON.stringify(api.parseStudyRequest(legacy))));
});
test('book pages travel with the heading and summary while old PDF-only headings still parse',()=>{
 const bookPreview={...preview,source:{...preview.source,pages:[{page:44,bookPage:36},{page:45,bookPage:37}]}};
 const heading=api.parseStudyRequest(api.encodeStudyRequest(bookPreview,'Book goal',''));
 assert.deepEqual(JSON.parse(JSON.stringify(heading.bookPages)),[36,37]);
 assert.match(api.studyRequestSummary(heading),/书内第36–37页（PDF第44–45页）/);
 const legacy=api.parseStudyRequest(api.encodeStudyRequest(preview,'',''));
 assert.equal(legacy.bookPages,undefined);assert.match(api.studyRequestSummary(legacy),/PDF第2–3页/);
 const bad=api.encodeStudyRequest(bookPreview,'','').replace('"bookPages":[36,37]','"bookPages":[36]');
 assert.equal(api.parseStudyRequest(bad),null);
 assert.equal(api.studyPagesLabel([44,45],[36,37]),'书内第36–37页（PDF第44–45页）');
 assert.equal(api.studyPagesLabel([44,45],[36,null]),'PDF第44–45页');
});
