// Older/imported instance snapshots store a filename but may not have installedTypes.
// Folder identity is not inferable from a .zip extension. Never mutate the library here.
export async function resolveContentFolder(row, kinds, read) {
  const known=kinds.find(kind=>kind.type===row.type);
  if(known)return {status:'found',folder:known.id,file:row.file};
  const normalize=name=>String(name||'').replace(/\.disabled$/i,'').toLowerCase();
  const wanted=normalize(row.file);
  if(!wanted)return {status:'missing'};
  const answers=await Promise.allSettled(kinds.map(kind=>read(kind.id)));
  const matches=[];
  for(const [i,result] of answers.entries()){
    if(result.status!=='fulfilled'||!Array.isArray(result.value))continue;
    const entries=result.value.filter(f=>normalize(f.file_name)===wanted);
    if(entries.length)matches.push({folder:kinds[i].id,file:(entries.find(e=>e.file_name===row.file)||entries[0]).file_name});
  }
  if(matches.length>1)return {status:'ambiguous'};
  if(answers.some(r=>r.status!=='fulfilled'||!Array.isArray(r.value)))return {status:'unavailable'};
  return matches.length?{status:'found',...matches[0]}:{status:'missing'};
}
