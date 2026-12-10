import {useEffect,useState} from "react";
import {Lava,CutTitle,Sub,Card,CardInput,CollageMenu,Hint,useScreenSize,useOpening} from "./collage-ui";

type Auth=(kind:string,email?:string,password?:string)=>Promise<unknown>;
// Signing in: EMAIL and PASSWORD on cards, the choices as a cut-out menu.
export function Login({onBack,authenticate,readable}:{onBack:()=>void;authenticate:Auth;readable:(e:unknown)=>string}){
  const [register,setRegister]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const {px}=useScreenSize(),opening=useOpening();
  useEffect(()=>{
    const esc=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!busy)onBack();};
    addEventListener("keydown",esc);
    return ()=>removeEventListener("keydown",esc);
  },[busy,onBack]);
  async function submit(kind:string,email="",password=""){
    setBusy(true);setError("");
    try{await authenticate(kind,email,password);}
    catch(err){setError(readable(err));}
    finally{setBusy(false);}
  }
  return <div className={"cl-screen"+opening}>
    <Lava/>
    <form className="cl-layout" aria-labelledby="login-title" onSubmit={event=>{
      event.preventDefault();
      if(busy)return;
      const values=new FormData(event.currentTarget);
      void submit(register?"register":"email",String(values.get("email")).trim(),String(values.get("password")));
    }}>
      <div className="cl-left">
        <span id="login-title" className="sr-only">{register?"Create an account":"Sign in"}</span>
        <CutTitle text={register?"NEW PLAYER":"SIGN IN"} cap={px>1?26:20} seed={21} px={px}/>
        <Sub>{register?"Make an account to fight on any web page":"Sign in to fight on any web page"}</Sub>
        <div className="cl-cards" style={{width:"min(420px, 100%)"}}>
          <Card head="EMAIL"><label><span className="sr-only">Email</span><CardInput name="email" type="email" autoComplete="email" required autoFocus placeholder="you@example.com"/></label></Card>
          <Card head="PASSWORD"><label><span className="sr-only">Password</span><CardInput name="password" type="password" autoComplete={register?"new-password":"current-password"} minLength={register?6:1} required/></label></Card>
        </div>
        {error&&<p role="alert" className="cl-error">{error}</p>}
      </div>
      <div className="cl-left" style={{alignContent:"center"}}>
        <CollageMenu px={px} label="Sign-in options" items={[
          {key:"go",label:busy?"Connecting…":register?"Create account":"Sign in",cap:19,type:"submit",disabled:busy,live:true},
          {key:"google",label:"Sign in with Google",cap:12,disabled:busy,onPick:()=>void submit("google")},
          {key:"mode",label:register?"I have an account":"Create an account",cap:12,disabled:busy,onPick:()=>{setRegister(!register);setError("");}},
          {key:"back",label:"Back",cap:12,disabled:busy,onPick:onBack},
        ]}/>
      </div>
    </form>
    <Hint><span><b>Esc</b> Back</span><span><b>Enter</b> Confirm</span></Hint>
  </div>;
}
