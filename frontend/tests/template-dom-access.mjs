// Regression: globals such as document/window are not exposed as Vue template context.
// Navigation/unmount can race an action's focus restore; DOM work lives in <script> behind refs.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {parse,compileScript,compileTemplate} from '@vue/compiler-sfc'
const root=fileURLToPath(new URL('../src/',import.meta.url))
const list=async d=>(await Promise.all((await fs.readdir(d,{withFileTypes:true})).map(x=>x.isDirectory()?list(path.join(d,x.name)):x.name.endsWith('.vue')?[path.join(d,x.name)]:[]))).flat()
let count=0;const failures=[]
for(const f of await list(root)){
 const source=await fs.readFile(f,'utf8'),name=path.relative(root,f),{descriptor,errors}=parse(source,{filename:f})
 if(errors.length){failures.push(...errors.map(e=>name+': '+e));continue}
 if(!descriptor.template)continue
 const bindings=descriptor.scriptSetup?compileScript(descriptor,{id:name}).bindings:{}
 const r=compileTemplate({id:name,filename:f,source:descriptor.template.content,compilerOptions:{bindingMetadata:bindings}})
 failures.push(...r.errors.map(e=>name+': '+e))
 if(/\b_ctx\.(?:document|window|globalThis)\b/.test(r.code))failures.push(name+': template resolves a DOM global on component context')
 count++
}
if(failures.length)throw Error(failures.join('\n'))
console.log(count+' Vue templates: no unbound document/window/globalThis lookups')
