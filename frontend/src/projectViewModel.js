import {releaseMatches} from './workspaceModel.js'
export function compatibleProjectVersions(versions,target,type,only=true){
 return !only||!target||type==='modpack'?versions:versions.filter(v=>releaseMatches(v,target,type))
}
export function projectDependencyReferences(version,max=10){
 const all=Array.isArray(version?.dependencies)?version.dependencies.filter(d=>d&&typeof d==='object'):[]
 const entries=all.slice(0,max).map((d,i)=>({
  key:String(i)+':'+String(d.project_id||d.version_id||d.file_name||'unknown'),
  projectId:typeof d.project_id==='string'&&d.project_id?d.project_id:null,
  label:String(d.file_name||d.version_id||d.project_id||''),
  depType:typeof d.dependency_type==='string'?d.dependency_type:'unknown'
 }))
 return {total:all.length,entries}
}
export function projectHasInstall(installing,projectSlug,versions){
 return !!projectSlug&&(installing.includes(projectSlug)||versions.some(v=>installing.includes(v.id)))
}
