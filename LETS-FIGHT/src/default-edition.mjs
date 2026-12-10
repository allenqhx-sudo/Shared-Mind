export const DEFAULT_ROOM_ID="3f7eb575-1552-4be4-b399-16c5be5fea59";
export const PREVIOUS_BEAR_ROOM_ID="e902075b-01d1-4a00-9c05-42c6ed021916";
const retiredBearRooms=new Set([
  PREVIOUS_BEAR_ROOM_ID,
  "77541f82-5071-48f1-91f0-b31b178b4097",
  "a32e234e-548f-4418-86a1-d3612a395fcd",
  "892c0178-b2e3-4d27-af58-a32cb366f0d7",
  "a4135833-1790-435b-9dd5-ac1f00b07fea",
  "ddc1f0e6-6740-4115-bbd8-b816a78edbb9",
  "aa418731-a239-4ea4-a64c-a854eebe3266"
]);

// Only public bear invitations follow the latest edition. Each older build
// can finish its existing match with its own frozen geometry.
export function resolveRoomId(id){
  if(typeof id!=="string")return id;
  const canonical=id.toLowerCase();
  return canonical===DEFAULT_ROOM_ID||retiredBearRooms.has(canonical)?DEFAULT_ROOM_ID:id;
}
export const DEFAULT_MAP_ID="web-dfd169267e9176d6";
export const DEFAULT_MAP_SOURCE="https://mdn.github.io/learning-area/accessibility/assessment-finished/index.html";

export const LEGACY_EDITION_ROOM_ID="8ba0041d-7b58-4838-8252-fc5bbb4a0e01";
export const EDITION_URL="https://page-playfield.allenqhx.chatgpt.site/editions/lunar-arcade/index.html";
