// Match a typed "epiano" against "E-Piano" without changing the preset key.
export function librarySearch(query){
  const terms=String(query).trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const joined=text=>text.replace(/[-‐‑]/gu,'');
  return text=>{
    const value=text.toLocaleLowerCase();
    return terms.every(term=>value.includes(term)||(joined(term)!==''&&joined(value).includes(joined(term))));
  };
}
