/** Preserve newer or failed edits until a successful save or explicit discard. */
export function createRefreshGuard({settle,load}) {
  const versions=new Map(),dirty=new Set();
  let generation=0;
  return {
    change(id){generation++;const version=(versions.get(id)||0)+1;versions.set(id,version);dirty.add(id);return version;},
    saved(id,version){if(versions.get(id)===version)dirty.delete(id);},
    forget(id){dirty.delete(id);versions.delete(id);},
    isDirty(id){return dirty.has(id);},
    get dirty(){return dirty.size>0;},
    async refresh({discard=false}={}){
      await settle();
      if(dirty.size&&!discard){const error=new Error('Unsaved edits were kept on this page. Export the review or retry saving before refreshing the local queue.');error.code='unsaved-edits';throw error;}
      const loadingGeneration=generation;
      const rows=await load();
      if(generation!==loadingGeneration)throw new Error("A new edit was made while the queue loaded. Unsaved edits were kept; save or export before refreshing again.");
      // A failed load cannot count as the user's edits being discarded.
      if(discard){dirty.clear();versions.clear();}
      return rows;
    }
  };
}
