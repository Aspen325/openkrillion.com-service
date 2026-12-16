export function bundled(html,files){
 if(!files)return html;
 // Keep each resource at the first link in its group. All entry modules
 // are deferred. Imports in the bundle follow the original document order.
 let script=false,style=false;
 return html.replace(/<script type="module" src="\/[\w-]+\.mjs[^"]*"><\/script>|<link rel="stylesheet" href="\/[\w-]+\.css[^"]*">/g,tag=>{
  if(tag.startsWith('<script')){
   if(script)return '';
   script=true;
   return '<script type="module" src="'+files.js+'"></script>';
  }
  if(style)return '';
  style=true;
  return '<link rel="stylesheet" href="'+files.css+'">';
 });
}
