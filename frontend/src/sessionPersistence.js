// Web storage never owns reusable login credentials. Preserve all non-secret settings.
export function publicSettings(settings) {
  const clean={...(settings && typeof settings==='object' ? settings : {})};
  if(Object.hasOwn(clean,'pcToken')) clean.pcToken='';
  if(Object.hasOwn(clean,'friendsToken')) clean.friendsToken='';
  if(clean.elyby && typeof clean.elyby==='object') {
    clean.elyby={...clean.elyby};
    for(const key of ['accessToken','clientToken']) if(Object.hasOwn(clean.elyby,key)) clean.elyby[key]='';
  }
  return clean;
}
