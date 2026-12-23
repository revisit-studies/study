import{o as e}from"./rolldown-runtime-BCiCTKAo.js";import{t}from"./Alert-CSDGTOiy.js";import{Bt as n,Nt as r,Ot as i,St as a,zt as o}from"./index-ms9eTR0s.js";import{t as s}from"./Button-Tji68ASi.js";import{t as c}from"./Code-yVrlPgSc.js";import{t as l}from"./Paper-DJW6kYga.js";import{t as u}from"./ScrollArea-8SZD1qs7.js";import{t as d}from"./Text-BwH7lp6Q.js";import{t as f}from"./Title-l_4doJm0.js";import{t as p}from"./react-D2YmWxFb.js";import{t as m}from"./jsx-runtime-BB9-612F.js";var h=e(p(),1),g=e(m(),1),_={JSON:`{
  "name": "d3",
  "version": "7.9.0",
  "engines": { "node": ">=18" },
  "keywords": ["visualization", "data"],
  "repository": { "type": "git", "url": "https://github.com/d3/d3" },
  "dependencies": { "d3-array": "^3.2.4", "d3-scale": "^4.0.2" }
}`,JSONC:`// Visualization package configuration
{
  "name": "d3",
  "version": "7.9.0",
  "engines": { "node": ">=18" },
  "keywords": ["visualization", "data"],
  "repository": { "type": "git", "url": "https://github.com/d3/d3" },
  "dependencies": { "d3-array": "^3.2.4", "d3-scale": "^4.0.2" },
}`,JSON5:`// Visualization package configuration
{
  name: 'd3',
  version: '7.9.0',
  engines: { node: '>=18' },
  keywords: ['visualization', 'data'],
  repository: { type: 'git', url: 'https://github.com/d3/d3' },
  dependencies: { 'd3-array': '^3.2.4', 'd3-scale': '^4.0.2' },
}`,HJSON:`# Visualization package configuration
name: d3
version: 7.9.0
engines: {
  node: >=18
}
keywords: [
  visualization
  data
]
repository: {
  type: git
  url: https://github.com/d3/d3
}
dependencies: {
  d3-array: ^3.2.4
  d3-scale: ^4.0.2
}`,YAML:`# Visualization package configuration
name: d3
version: 7.9.0
engines:
  node: ">=18"
keywords:
  - visualization
  - data
repository:
  type: git
  url: https://github.com/d3/d3
dependencies:
  d3-array: ^3.2.4
  d3-scale: ^4.0.2`,TOML:`# Visualization package configuration
name = "d3"
version = "7.9.0"
keywords = ["visualization", "data"]

[engines]
node = ">=18"

[repository]
type = "git"
url = "https://github.com/d3/d3"

[dependencies]
d3-array = "^3.2.4"
d3-scale = "^4.0.2"`,XML:`<?xml version="1.0"?>
<package>
  <name>d3</name>
  <version>7.9.0</version>
  <engines><node>&gt;=18</node></engines>
  <keywords><keyword>visualization</keyword><keyword>data</keyword></keywords>
  <repository type="git"><url>https://github.com/d3/d3</url></repository>
  <dependencies><dependency name="d3-array">^3.2.4</dependency><dependency name="d3-scale">^4.0.2</dependency></dependencies>
</package>`},v={JSON:`[
  { "student": "Alice", "quiz1": 88, "quiz2": 95, "final": 92, "sports": ["tennis"], "absences": 0 },
  { "student": "Bob", "quiz1": 76, "quiz2": 82, "final": 91, "sports": ["soccer", "track"], "absences": 1 },
  { "student": "Carla", "quiz1": 90, "quiz2": 87, "final": 89, "sports": ["swimming"], "absences": 0 }
]`,JSONC:`// Student assessment records
[
  { "student": "Alice", "quiz1": 88, "quiz2": 95, "final": 92, "sports": ["tennis"], "absences": 0 },
  { "student": "Bob", "quiz1": 76, "quiz2": 82, "final": 91, "sports": ["soccer", "track"], "absences": 1 },
  { "student": "Carla", "quiz1": 90, "quiz2": 87, "final": 89, "sports": ["swimming"], "absences": 0 },
]`,JSON5:`// Student assessment records
[
  { student: 'Alice', quiz1: 88, quiz2: 95, final: 92, sports: ['tennis'], absences: 0 },
  { student: 'Bob', quiz1: 76, quiz2: 82, final: 91, sports: ['soccer', 'track'], absences: 1 },
  { student: 'Carla', quiz1: 90, quiz2: 87, final: 89, sports: ['swimming'], absences: 0 },
]`,HJSON:`# Student assessment records
[
  {
    student: Alice
    quiz1: 88
    quiz2: 95
    final: 92
    sports: [
      tennis
    ]
    absences: 0
  }
  {
    student: Bob
    quiz1: 76
    quiz2: 82
    final: 91
    sports: [
      soccer
      track
    ]
    absences: 1
  }
  {
    student: Carla
    quiz1: 90
    quiz2: 87
    final: 89
    sports: [
      swimming
    ]
    absences: 0
  }
]`,YAML:`# Student assessment records
- student: Alice
  quiz1: 88
  quiz2: 95
  final: 92
  sports: [tennis]
  absences: 0
- student: Bob
  quiz1: 76
  quiz2: 82
  final: 91
  sports: [soccer, track]
  absences: 1
- student: Carla
  quiz1: 90
  quiz2: 87
  final: 89
  sports: [swimming]
  absences: 0`,TOML:`# Student assessment records
[[students]]
student = "Alice"
quiz1 = 88
quiz2 = 95
final = 92
sports = ["tennis"]
absences = 0

[[students]]
student = "Bob"
quiz1 = 76
quiz2 = 82
final = 91
sports = ["soccer", "track"]
absences = 1

[[students]]
student = "Carla"
quiz1 = 90
quiz2 = 87
final = 89
sports = ["swimming"]
absences = 0`,XML:`<?xml version="1.0"?>
<students>
  <student name="Alice"><quiz1>88</quiz1><quiz2>95</quiz2><final>92</final><sports><sport>tennis</sport></sports><absences>0</absences></student>
  <student name="Bob"><quiz1>76</quiz1><quiz2>82</quiz2><final>91</final><sports><sport>soccer</sport><sport>track</sport></sports><absences>1</absences></student>
  <student name="Carla"><quiz1>90</quiz1><quiz2>87</quiz2><final>89</final><sports><sport>swimming</sport></sports><absences>0</absences></student>
</students>`},y={config:[{id:`version`,prompt:`What is the value of the version field?`,options:[`7.9.0`,`7.9`,`>=18`,`^4.0.2`]},{id:`node`,prompt:`What Node version does this package require?`,options:[`>=18`,`7.9.0`,`^3.2.4`,`No version is specified`]},{id:`keywords`,prompt:`How many values does the keywords field contain?`,options:[`One`,`Two`,`Three`,`Four`]}],tabular:[{id:`bobFinal`,prompt:`What is Bob’s final-exam grade?`,options:[`82`,`89`,`91`,`95`]},{id:`aliceQuiz`,prompt:`On which quiz did Alice receive her higher grade?`,options:[`Quiz 1`,`Quiz 2`,`They are equal`,`Neither quiz`]},{id:`twoSports`,prompt:`Which student participates in two sports?`,options:[`Alice`,`Bob`,`Carla`,`No student`]},{id:`noAbsences`,prompt:`Which students have zero absences?`,options:[`Alice and Bob`,`Bob and Carla`,`Alice and Carla`,`All students`]}]};function b(e,t,n){let r=e===`config`?`software configuration`:`student-record table`;return t===`reading`?[`Inspect this `,r,` expressed in `,n,`, then answer each question.`].join(``):t===`authoring`?[`Create the requested `,r,` data in `,n,`. The target structure is shown in JSON as a format-neutral reference.`].join(``):[`Edit the `,r,` data expressed in `,n,`. Record the complete revised document in the editor.`].join(``)}function x(e){return e===`config`?`{
  "name": "sample-viz-plugin",
  "version": "1.0.0",
  "enabled": true,
  "themes": ["light", "dark"],
  "repository": { "type": "git", "url": "https://example.org/plugin" }
}`:`[
  { "student": "Dion", "quiz1": 84, "quiz2": 90, "final": 88, "sports": ["basketball"], "absences": 0 },
  { "student": "Eve", "quiz1": 93, "quiz2": 91, "final": 94, "sports": ["volleyball", "track"], "absences": 2 }
]`}function S(e){return e===`config`?[`Change the package version to 8.0.0.`,`Add "d3-shape": "^3.2.0" under dependencies.`,`Remove the repository URL while retaining its type.`,`Add "accessibility" to the keywords list.`]:[`Add 5 points to every final-exam grade.`,`Add "chess" to every student’s sports list.`,`Remove quiz1 from every student record.`,`Add a passing field: true when the revised final grade is at least 90, otherwise false.`]}function C({parameters:e,setAnswer:p}){let m=e.dataContext===`config`?_[e.format]:v[e.format],[C,w]=(0,h.useState)({}),[T,E]=(0,h.useState)(e.taskType===`modifying`?m:``),[D,O]=(0,h.useState)(!1),k=(0,h.useMemo)(()=>Date.now(),[]),A=y[e.dataContext],j=e.taskType===`reading`?A.every(({id:e})=>C[e]):T.trim().length>0;return(0,g.jsxs)(a,{gap:`md`,maw:1080,mx:`auto`,children:[(0,g.jsxs)(n,{gap:`xs`,children:[(0,g.jsx)(o,{color:e.dataContext===`config`?`violet`:`cyan`,variant:`light`,children:e.dataContext.toUpperCase()}),(0,g.jsx)(o,{variant:`light`,children:e.format}),(0,g.jsx)(o,{variant:`outline`,children:e.taskType})]}),(0,g.jsx)(t,{color:`gray`,title:`Task`,children:b(e.dataContext,e.taskType,e.format)}),e.taskType===`authoring`&&(0,g.jsxs)(l,{withBorder:!0,p:`md`,children:[(0,g.jsx)(f,{order:4,mb:`xs`,children:`Target structure`}),(0,g.jsx)(c,{block:!0,children:x(e.dataContext)})]}),(0,g.jsxs)(l,{withBorder:!0,p:`md`,children:[(0,g.jsx)(f,{order:4,mb:`xs`,children:e.taskType===`authoring`?`Starting point`:`Data`}),e.taskType===`authoring`?(0,g.jsx)(d,{c:`dimmed`,children:`Use the target structure above to write a new document in the assigned format.`}):(0,g.jsx)(u,{h:300,type:`auto`,children:(0,g.jsx)(c,{block:!0,children:m})})]}),e.taskType===`reading`?(0,g.jsx)(a,{gap:`lg`,children:A.map(e=>(0,g.jsx)(i.Group,{label:e.prompt,value:C[e.id]||``,onChange:t=>w(n=>({...n,[e.id]:t})),withAsterisk:!0,children:(0,g.jsx)(a,{gap:`xs`,mt:`xs`,children:e.options.map(e=>(0,g.jsx)(i,{value:e,label:e,disabled:D},e))})},e.id))}):(0,g.jsxs)(g.Fragment,{children:[e.taskType===`modifying`&&(0,g.jsx)(t,{color:`orange`,title:`Required changes`,children:(0,g.jsx)(`ol`,{children:S(e.dataContext).map(e=>(0,g.jsx)(`li`,{children:e},e))})}),(0,g.jsx)(r,{"aria-label":[e.format,e.taskType,`editor`].join(` `),autosize:!0,minRows:14,label:[e.format,`document`].join(` `),value:T,onChange:e=>E(e.currentTarget.value),disabled:D,styles:{input:{fontFamily:`monospace`,fontSize:14}}})]}),(0,g.jsx)(s,{onClick:()=>{O(!0);let t={taskId:e.taskId,dataContext:e.dataContext,format:e.format,taskType:e.taskType,elapsedSeconds:Math.round((Date.now()-k)/1e3)};p({status:!0,answers:e.taskType===`reading`?{...t,responses:C}:{...t,document:T}})},disabled:D||!j,children:D?`Task recorded`:`Record task response`})]})}export{_ as CONFIG_DOCUMENTS,v as TABULAR_DOCUMENTS,C as default};