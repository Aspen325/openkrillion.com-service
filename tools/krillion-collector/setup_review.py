import json
from pathlib import Path
from playwright.sync_api import sync_playwright
from collector import allowed, check_config, snapshot, score_of, visible_one

PICK = """() => new Promise((resolve,reject)=>{
 const tips=['Click the question','Click one answer','Click its point value','Click another answer in the same list'];
 const note=document.createElement('div'), picks=[];
 note.style.cssText='position:fixed;bottom:5px;left:5px;background:#133950;color:white;padding:10px;z-index:2147483647;pointer-events:none';
 document.body.append(note);
 const show=()=>note.textContent=tips[picks.length]+' (Esc cancels)';
 show();
 function stop(){note.remove();window.removeEventListener('click',click,true);window.removeEventListener('keydown',key,true)}
 function key(e){if(e.key==='Escape'){stop();resolve(null)}}
 function common(a,b){while(a&&!a.contains(b))a=a.parentElement;return a}
 function path(el,root){
   let parts=[];
   while(el!==root){
     let parent=el.parentElement;
     parts.unshift(el.localName+':nth-child('+([...parent.children].indexOf(el)+1)+')');
     el=parent;
   }
   return ':scope > '+parts.join(' > ');
 }
 function click(e){
   e.preventDefault();e.stopImmediatePropagation();picks.push(e.target);
   if(picks.length<4)return show();
   stop();
   try{
     const [q,a,s,b]=picks, row=common(a,s), list=common(row,b), panel=common(list,q);
     if(!panel||panel===document.body||panel===document.documentElement||row===list||row===a||row===s||panel===q)
       throw Error('Select separate fields inside a single review panel');
     let other=b;
     while(other.parentElement!==list)other=other.parentElement;
     if(row.parentElement!==list||row.localName!==other.localName)throw Error('Select sibling rows');
     const cls=[...row.classList].filter(c=>other.classList.contains(c));
     const child=row.localName+cls.map(c=>'.'+CSS.escape(c)).join('');
     const answer=path(a,row);
     if(other.querySelector(answer)!==b)throw Error('Inconsistent answer fields');
     resolve({scope:panel.id?'#'+CSS.escape(panel.id):'html'+path(panel,document.documentElement).slice(6),
       prompt:path(q,panel),row:(list===panel?':scope':path(list,panel))+' > '+child,
       answer,score:path(s,row)});
   }catch(err){reject(err)}
 }
 window.addEventListener('click',click,true);window.addEventListener('keydown',key,true);
})"""

def main():
    with sync_playwright() as pw:
        ctx=pw.chromium.launch_persistent_context('.browser-profile',headless=False)
        try:
            page=ctx.pages[0] if ctx.pages else ctx.new_page()
            page.goto('https://krillion.io/',wait_until='domcontentloaded')
            while True:
                input('Open a completed review with two answers visible. Press Enter and follow the browser instructions. ')
                allowed(page)
                try:
                    cfg=page.evaluate(PICK)
                    if not cfg:
                        return
                    allowed(page)
                    check_config(cfg)
                    print(visible_one(visible_one(page,cfg['scope']),cfg['prompt']).inner_text())
                    rows=snapshot(page,cfg)
                    if len(rows)<2:
                        raise ValueError('Need two matching rows')
                    for r in rows:
                        score_of(r['score'])
                    print(len(rows),'matched. Sample:',rows[:3])
                except Exception as error:
                    if page.is_closed():
                        raise
                    print(error)
                    continue
                if input('Correct question, answers and points? Type yes to save, or Enter to retry. ').strip().lower()=='yes':
                    dest=Path('selectors.json')
                    if dest.exists():
                        dest=Path('selectors.new.json')
                    with dest.open('x') as f:
                        json.dump(cfg,f,indent=2)
                    print('Saved',dest)
                    return
        finally:
            ctx.close()

if __name__=='__main__':
    main()
