/** Per-window view state; no copies of user records, IPC data or saved settings. */
export const workspaceSession = { librarySort: 'recent', libraryId: null, hit: null };

const asText=value=>String(value??'');
const folded=(value,lang)=>asText(value).toLocaleLowerCase(lang||'en');
function timestamp(value){
  if(value==null||value==='')return 0;
  const n=typeof value==='number'?value:Date.parse(value);
  return Number.isFinite(n)&&n>0?n:0;
}
function versionText(value){const v=asText(value).trim();return v==='...'?'':v;}
function descendingVersion(a,b,collator){
  const aa=versionText(a),bb=versionText(b);
  if(!aa||!bb)return Number(!!bb)-Number(!!aa);
  return collator.compare(bb,aa);
}
export function sortInstances(items,order='recent',lang='ru',loaderLabel=id=>id){
  const name=new Intl.Collator(lang,{numeric:true,sensitivity:'base'});
  // Resolve version/loader labels/ISO dates once per item, not each
  // comparator call. Collation and the original name tie-break stay identical.
  const key=i=>order==='created'?timestamp(i.created):order==='version'?versionText(i.version):order==='loader'?asText(loaderLabel(i.loader)):timestamp(i.lastPlayed);
  return items.map(item=>({item,label:asText(item.name),key:order==='name'?null:key(item)})).sort((a,b)=>{
    const first=order==='name'?0:order==='version'?descendingVersion(a.key,b.key,name):order==='loader'?name.compare(a.key,b.key):b.key-a.key;
    return first||name.compare(a.label,b.label);
  }).map(row=>row.item);
}
export function libraryVersions(items,lang='ru'){
  const collator=new Intl.Collator(lang,{numeric:true,sensitivity:'base'});
  return [...new Set(items.filter(i=>!i.hidden).map(i=>versionText(i.version)).filter(Boolean))].sort((a,b)=>descendingVersion(a,b,collator));
}
export function filterLibraryInstances(items,{query='',loader='',version='',lang='ru',loaderLabel=id=>id}={}){
  const tokens=folded(query,lang).trim().split(/\s+/).filter(Boolean);
  return items.filter(i=>{
    if(i.hidden||(loader&&i.loader!==loader)||(version&&versionText(i.version)!==version))return false;
    if(!tokens.length)return true;
    const searchable=folded([i.name,i.version,i.loader,loaderLabel(i.loader)].map(asText).join(' '),lang);
    return tokens.every(token=>searchable.includes(token));
  });
}
// Human-readable presentation of actual provider titles. If metadata is
// unavailable, format only the actual slug/file stem; never infer a project ID.
export function contentDisplayName(title,slug,file){
  const supplied=asText(title).trim();
  if(supplied)return supplied;
  const source=asText(slug).trim()||asText(file).replace(/\.disabled$/i,'').replace(/\.(jar|zip)$/i,'');
  const label=source.replace(/[-_]+/g,' ').replace(/\s+/g,' ').trim();
  if(!label)return asText(file)||asText(slug);
  return label===source&&!/\s/.test(label)?label:label.charAt(0).toUpperCase()+label.slice(1);
}

export function catalogMetadataKey(value){
 return typeof value==='string'&&/^[a-zA-Z0-9._-]{2,64}$/.test(value)&&!['__proto__','constructor','prototype'].includes(value)?value:'';
}
export function catalogMetadataPatch(requested,records){
 const wanted=new Set(requested.map(catalogMetadataKey).filter(Boolean)),patch=new Map();
 if(!Array.isArray(records))return patch;
 for(const p of records){
  const keys=[catalogMetadataKey(p?.slug),catalogMetadataKey(p?.id)].filter(Boolean);
  if(!keys.some(key=>wanted.has(key)))continue;
  const title=typeof p.title==='string'?p.title.trim().slice(0,256):'';
  const icon=typeof p.icon_url==='string'&&/^https:\/\//i.test(p.icon_url)?p.icon_url:'';
  for(const key of keys)patch.set(key,{title,icon,resolved:true});
 }
 for(const key of wanted)if(!patch.has(key))patch.set(key,{title:'',icon:'',resolved:true});
 return patch;
}

// Preview declared support. The installer remains authoritative for dependency resolution.
export function releaseMatches(version, target, type) {
  if (!target || type === 'modpack') return true;
  if (!version.game_versions?.includes(target.version)) return false;
  if (type !== 'mod') return true;
  const loader = target.loader === 'forgeoptifine' ? 'forge' : target.loader;
  return version.loaders?.includes(loader) ||
    (target.loader === 'quilt' && version.loaders?.includes('fabric')) || false;
}
