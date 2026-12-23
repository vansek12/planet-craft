// Content writes belong to the instance & kind captured at dispatch,
// never whichever route happens to be visible when IPC resolves.
export function contentMutationKey(instanceId,kind,file){
 return JSON.stringify([instanceId,kind,String(file||'').replace(/\.disabled$/i,'').toLowerCase()]);
}
export function contentViewMatches(currentId,currentKind,tab,id,kind){return currentId===id&&currentKind===kind&&tab==='content';}
export function catalogSlugForFile(inst,kind,file,folderFor){
 const name=String(file||'').replace(/\.disabled$/i,'').toLowerCase();
 if(!inst||!name)return '';
 for(const [slug,recorded] of Object.entries(inst.installedFiles||{})){
  if(String(recorded).replace(/\.disabled$/i,'').toLowerCase()===name&&folderFor(inst.installedTypes?.[slug]||'mod',inst)==='instances/'+inst.id+'/'+kind)return slug;
 }
 return '';
}
export function removeCatalogFile(inst,kind,file,folderFor){
 const base=String(file).replace(/\.disabled$/i,''),files={...(inst.installedFiles||{})},types={...(inst.installedTypes||{})};
 for(const [slug,recorded] of Object.entries(files)){
  if(String(recorded).replace(/\.disabled$/i,'')===base&&folderFor(types[slug]||'mod',inst)===`instances/${inst.id}/${kind}`){
   delete files[slug];delete types[slug];
  }
 }
 return {files,types};
}
