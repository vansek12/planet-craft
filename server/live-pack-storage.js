// Render's free/ephemeral root is not shared-pack storage. Never turn a
// missing mount into a fresh writable empty pack tree after a cold start.
const fs=require('node:fs');
const path=require('node:path');
const unescapeMountField=value=>value.replace(/\\([0-7]{3})/g,(_,n)=>String.fromCharCode(parseInt(n,8)));
const ephemeralTypes=new Set(['overlay','tmpfs','ramfs','rootfs','proc','sysfs','devtmpfs','devpts','cgroup','cgroup2','squashfs']);
function contains(root,child){const relative=path.posix.relative(root,child);return relative===''||(!relative.startsWith('../')&&relative!=='..'&&!path.posix.isAbsolute(relative));}
function dedicatedMount(directory,mountInfo){
  if(!path.posix.isAbsolute(directory))return false;
  const mounts=String(mountInfo).split('\n').map(line=>{
    const [left,right]=line.split(' - ');
    if(!right)return null;
    const fields=left.split(' '),type=right.split(' ')[0];
    return fields.length>=6?{point:unescapeMountField(fields[4]),options:fields[5].split(','),type}:null;
  }).filter(m=>m&&contains(m.point,directory)).sort((a,b)=>b.point.length-a.point.length);
  const mount=mounts[0];
  return !!mount&&mount.point!=='/'&&!ephemeralTypes.has(mount.type)&&mount.options.includes('rw');
}
function locate(candidate){
  // The chosen pack subdirectory need not exist yet; resolve the nearest
  // existing ancestor before validating mount containment, including symlinks.
  let existing=candidate,suffix=[];
  while(true){
    try{
      const real=fs.realpathSync(existing);
      if(!fs.statSync(real).isDirectory())throw Error('Not a directory');
      fs.accessSync(real,fs.constants.W_OK|fs.constants.X_OK);
      return path.join(real,...suffix.reverse());
    }catch(error){
      if(error.code!=='ENOENT')throw error;
      const parent=path.dirname(existing);
      if(parent===existing)throw error;
      suffix.push(path.basename(existing));existing=parent;
    }
  }
}
function createStoragePolicy({configured,fallback,render=false,platform=process.platform,readMountInfo=()=>fs.readFileSync('/proc/self/mountinfo','utf8'),resolvePath=locate}){
  const explicit=typeof configured==='string'&&configured.trim()!=='';
  const directory=path.resolve(explicit?configured:fallback);
  function status(){
    // Standalone/local servers keep the existing behavior and administrator-
    // selected data path. Render requires its own separate, writable mount.
    if(!render)return {writable:true,mode:'local',verified:false};
    if(!explicit)return {writable:false,mode:'unconfigured',verified:false};
    if(platform!=='linux'||!path.isAbsolute(configured))return {writable:false,mode:'unverified',verified:false};
    try{
      if(dedicatedMount(resolvePath(directory),readMountInfo()))return {writable:true,mode:'mounted',verified:true};
    }catch{}
    return {writable:false,mode:'unverified',verified:false};
  }
  return {directory,status};
}
module.exports={createStoragePolicy,dedicatedMount};
