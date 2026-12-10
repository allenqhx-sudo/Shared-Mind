import {initializeApp} from "firebase/app";
import config from "./firebase-config.mjs";
import {createRoomClient} from "./firebase-room.mjs";
export {readable} from "./firebase-room.mjs";
export const {api,authenticate,watchAccount,watchMatch,readRoomMap,sendControls,savePlayerSkin,watchPlayerSkin,logout,detach,roomCode,findRoom}=createRoomClient(initializeApp(config));
