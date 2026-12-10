import {useCallback,useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import Arena from "./arena";
import {authenticate,detach,logout,readable,watchAccount} from "./firebase-client.mjs";
import {Login} from "./login";
import "./globals.css";
import {TitleScreen} from "./start-screen";

type Account={uid:string;email?:string|null;displayName?:string|null};
function App(){
  const [user,setUser]=useState<Account|null|undefined>(undefined);
  // The start screen comes first; after that, signing in or choosing a character.
  const [started,setStarted]=useState(false);
  useEffect(()=>watchAccount((account:Account|null)=>{detach();setUser(account);}),[]);
  const back=useCallback(()=>setStarted(false),[]),start=useCallback(()=>setStarted(true),[]);
  const name=user?user.email||user.displayName||"a player":null;
  return <Arena key={user?.uid||"visitor"} signed={!!user} userId={user?.uid} logout={logout} started={started} onBack={back}>
    {user===undefined?<div className="gate" role="status" aria-label="Checking sign-in status"/>
      :!started?<TitleScreen onStart={start} signedAs={name} onSignOut={user?()=>void logout().catch(()=>undefined):undefined}/>
      :user===null?<Login onBack={back} authenticate={authenticate} readable={readable}/>:null}
  </Arena>;
}
createRoot(document.getElementById("root")!).render(<App/>);
