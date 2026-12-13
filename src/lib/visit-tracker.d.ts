export function visitPath(href:string):string|null;
export function trackPath(href:string):string|null;
export function recordVisit(path:string|null):void;
export function recordSiteAction(action:'qris_view'|'qris_download'):void;
export function recordClick(path:string,target:string,meta?:Record<string,string>):void;
export function startVisitTracking():()=>void;
