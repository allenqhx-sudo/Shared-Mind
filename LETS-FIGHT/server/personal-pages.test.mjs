import assert from "node:assert/strict";
import test from "node:test";
import {personalPageAllowed} from "./personal-pages.mjs";

test("personal site roots, static pages and dated blog articles can be imported",()=>{
  for(const [host,path,type] of [
    ["studio-7.neocities.org","/","html"],
    ["studio-7.neocities.org","/archive/第 1 天.html","html"],
    ["studio-7.neocities.org","/gallery","html"],
    ["studio-7.neocities.org","/fonts/styles.css","css"],
    ["a-sketchbook.wordpress.com","/","html"],
    ["a-sketchbook.wordpress.com","/2024/09/26/练习笔记/","html"],
    ["a-sketchbook.wordpress.com","/about/my-work/","html"],
    ["a-sketchbook.wordpress.com","/wp-content/themes/example/style.css","css"],
  ])assert.ok(personalPageAllowed(host,path,type),host+path);
});

test("the personal site reader accepts only tenant documents and their permitted CSS",()=>{
  for(const [host,path,type] of [
    ["api.wordpress.com","/","html"],["a.b.neocities.org","/","html"],
    ["studio-7.neocities.org","/picture.jpg","html"],
    ["studio-7.neocities.org","/paint.js","css"],
    ["a-sketchbook.wordpress.com","/wp-admin/","html"],
    ["a-sketchbook.wordpress.com","/wp-json/wp/v2/posts","html"],
    ["a-sketchbook.wordpress.com","/wp-content/themes/example/style.css","html"],
    ["a-sketchbook.wordpress.com","/2024/09/picture","image"]
  ])assert.equal(personalPageAllowed(host,path,type),false,host+path);
});
