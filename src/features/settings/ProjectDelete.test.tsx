import {webcrypto} from "node:crypto";
import {screen,waitFor,within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {http,HttpResponse} from "msw";
import {setupServer} from "msw/node";
import {vi} from "vitest";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import {envelope,handlersFor} from "../../mocks/handlers";
import {projectRecord} from "../../test/projectBindings";
import {renderApp} from "../../test/renderApp";
import {PROJECT_DELETE_PATH} from "./projectDelete";

const server=setupServer(...handlersFor("default"));
beforeAll(()=>server.listen({onUnhandledFrame:"error"}));
beforeEach(()=>{sessionStorage.clear();vi.stubGlobal("crypto",webcrypto);});
afterEach(()=>{server.resetHandlers();vi.unstubAllGlobals();});afterAll(()=>server.close());

type Capability={name:string;version:string;enabled:boolean;reason?:string};
/** `deleteCap`: absent (`null`), advertised (`true`) or present but refused to this principal, as for a non-owner (`false`). */
function fixture({enabled=false,deleteCap=true as boolean|null}={}){
 const record=projectRecord();record.binding.enabled=enabled;
 const other=projectRecord(2);other.binding.enabled=false;
 let items=[record,other];
 const caps:Capability[]=[{name:"projects.read",version:"1",enabled:true}];
 if(deleteCap!==null)caps.push({name:"project.delete",version:"1",enabled:deleteCap,...(deleteCap?{}:{reason:"Only the owner can delete projects"})});
 const reads={nav:0};
 server.use(
  http.get("/api/v1/bootstrap",()=>HttpResponse.json({...bootstrap,data:{...bootstrap.data,capabilities:[...bootstrap.data.capabilities.filter(c=>!caps.some(x=>x.name===c.name)),...caps]}})),
  http.get("/api/projects",()=>HttpResponse.json({items,next_cursor:null,execution:Object.fromEntries(items.map(i=>[i.binding.project_id,true]))})),
  http.get("/api/v1/projects",()=>{reads.nav++;return HttpResponse.json(envelope({items:items.map(i=>({id:i.binding.project_id,label:i.binding.name})),next_cursor:null,has_more:false,snapshot_id:"s",total:{value:items.length,accuracy:"exact"}}));}),
 );
 return {id:record.binding.project_id,name:record.binding.name,reads,remove:()=>{items=items.filter(i=>i!==record);}};
}
const card=async(name:string)=>(await screen.findByRole("heading",{name})).closest("li")!;
async function openDelete(name:string){
 await userEvent.click(within(await card(name)).getByRole("button",{name:"Delete project"}));
 return screen.getByRole("dialog",{name:`Delete ${name}?`});
}
async function confirm(dialog:HTMLElement,name:string,reason="Retired repository"){
 await userEvent.type(within(dialog).getByLabelText(/Type the project name/),name);
 await userEvent.type(within(dialog).getByLabelText("Reason"),reason);
}

test("Delete is hidden when the bootstrap does not advertise project.delete",async()=>{
 const f=fixture({deleteCap:null});renderApp("/settings?tab=projects");
 expect(within(await card(f.name)).getByRole("button",{name:"Start project"})).toBeVisible();
 expect(screen.queryByRole("button",{name:"Delete project"})).not.toBeInTheDocument();
});
test("Delete is hidden from a principal the capability is refused to (not the owner)",async()=>{
 const f=fixture({deleteCap:false});renderApp("/settings?tab=projects");
 expect(within(await card(f.name)).getByRole("button",{name:"Start project"})).toBeVisible();
 expect(screen.queryByRole("button",{name:"Delete project"})).not.toBeInTheDocument();
});
test("Delete is offered only for disabled projects",async()=>{
 const f=fixture({enabled:true});renderApp("/settings?tab=projects");
 expect(within(await card(f.name)).getByRole("button",{name:"Stop project"})).toBeVisible();
 expect(within(await card(f.name)).queryByRole("button",{name:"Delete project"})).not.toBeInTheDocument();
 expect(within(await card("Project 2")).getByRole("button",{name:"Delete project"})).toBeVisible();
});
test("cancel closes the dialog without sending anything",async()=>{
 const f=fixture();let sent=0;server.use(http.post(PROJECT_DELETE_PATH,()=>{sent++;return HttpResponse.json({});}));
 renderApp("/settings?tab=projects");
 const dialog=await openDelete(f.name);
 expect(within(dialog).getByText("The GitHub repository is not deleted.")).toBeVisible();
 await confirm(dialog,f.name);
 await userEvent.click(within(dialog).getByRole("button",{name:"Cancel"}));
 expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
 expect(sent).toBe(0);expect(await card(f.name)).toBeInTheDocument();
});
test("confirmation needs the exact project name and a reason",async()=>{
 const f=fixture();renderApp("/settings?tab=projects");
 const dialog=await openDelete(f.name);const button=within(dialog).getByRole("button",{name:"Delete"});
 await userEvent.type(within(dialog).getByLabelText(/Type the project name/),"project 1");
 await userEvent.type(within(dialog).getByLabelText("Reason"),"Retired");
 expect(button).toBeDisabled();
 await userEvent.clear(within(dialog).getByLabelText(/Type the project name/));
 await userEvent.type(within(dialog).getByLabelText(/Type the project name/),f.name);
 await userEvent.clear(within(dialog).getByLabelText("Reason"));await userEvent.type(within(dialog).getByLabelText("Reason"),"   ");
 expect(button).toBeDisabled();
 await userEvent.type(within(dialog).getByLabelText("Reason"),"Retired");
 expect(button).toBeEnabled();
});
test("a refusal shows the server's typed blockers verbatim and keeps the project",async()=>{
 const f=fixture();const bodies:{params:Record<string,unknown>}[]=[];
 server.use(http.post(PROJECT_DELETE_PATH,async({request})=>{bodies.push(await request.json() as {params:Record<string,unknown>});
  return HttpResponse.json({request_id:"r",code:"conflict",message:"project has blockers",retryable:false,details:{blockers:[{code:"live_attempts",count:2},"pending_deliveries"]}},{status:409});}));
 renderApp("/settings?tab=projects");
 const dialog=await openDelete(f.name);await confirm(dialog,f.name);
 await userEvent.click(within(dialog).getByRole("button",{name:"Delete"}));
 const blockers=await within(dialog).findByRole("list",{name:"Delete blockers"});
 expect(within(blockers).getAllByRole("listitem").map(li=>li.textContent)).toEqual(["live_attempts: 2","pending_deliveries"]);
 expect(within(dialog).getByText("project has blockers")).toBeVisible();
 expect(bodies[0]!.params).toEqual({project_id:f.id,operation_id:expect.stringMatching(/^[0-9a-f-]{36}$/),expected_revision:2,reason:"Retired repository"});
 await userEvent.click(within(dialog).getByRole("button",{name:"Delete"}));
 await waitFor(()=>expect(bodies).toHaveLength(2));
 expect(bodies[1]!.params.operation_id).not.toBe(bodies[0]!.params.operation_id);
 await userEvent.click(within(dialog).getByRole("button",{name:"Cancel"}));
 expect(await card(f.name)).toBeInTheDocument();
});
test("success removes the project from the Settings list and refetches the project navigation",async()=>{
 const f=fixture();let body:{params:Record<string,unknown>}|undefined;
 server.use(http.post(PROJECT_DELETE_PATH,async({request})=>{body=await request.json() as {params:Record<string,unknown>};f.remove();return HttpResponse.json({operation_id:body.params.operation_id,project_id:f.id,status:"deleted"});}));
 renderApp("/settings?tab=projects");
 const dialog=await openDelete(f.name);await confirm(dialog,f.name);
 const navReads=f.reads.nav;
 await userEvent.click(within(dialog).getByRole("button",{name:"Delete"}));
 await waitFor(()=>expect(screen.queryByRole("heading",{name:f.name})).not.toBeInTheDocument());
 expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
 expect(await card("Project 2")).toBeInTheDocument();
 expect(body?.params).toMatchObject({project_id:f.id,expected_revision:2});
 await waitFor(()=>expect(f.reads.nav).toBeGreaterThan(navReads));
});
test("an unknown outcome retries the same operation instead of minting a new one",async()=>{
 const f=fixture();const ids:unknown[]=[];
 server.use(http.post(PROJECT_DELETE_PATH,async({request})=>{const b=await request.json() as {params:Record<string,unknown>};ids.push(b.params.operation_id);
  if(ids.length===1)return HttpResponse.error();f.remove();return HttpResponse.json({operation_id:b.params.operation_id,status:"deleted"});}));
 renderApp("/settings?tab=projects");
 const dialog=await openDelete(f.name);await confirm(dialog,f.name);
 await userEvent.click(within(dialog).getByRole("button",{name:"Delete"}));
 await userEvent.click(await within(dialog).findByRole("button",{name:"Retry same delete"}));
 await waitFor(()=>expect(screen.queryByRole("heading",{name:f.name})).not.toBeInTheDocument());
 expect(ids).toHaveLength(2);expect(ids[1]).toBe(ids[0]);
});
