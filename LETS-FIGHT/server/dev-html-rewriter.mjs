// Match the HTMLRewriter callbacks used by the production Worker in Node preview.
import wasm from "html-rewriter-wasm";

export class DevHTMLRewriter {
  constructor() { this.handlers=[]; this.documentHandlers=[]; }
  on(selector, handler) { this.handlers.push([selector,handler]); return this; }
  onDocument(handler) { this.documentHandlers.push(handler); return this; }
  transform(response) {
    const handlers=this.handlers,documentHandlers=this.documentHandlers;
    const body=new ReadableStream({
      async start(controller) {
        const parser=new wasm.HTMLRewriter(chunk=>controller.enqueue(chunk.slice()));
        try {
          for(const [selector,handler] of handlers)parser.on(selector,handler);
          for(const handler of documentHandlers)parser.onDocument(handler);
          await parser.write(new Uint8Array(await response.arrayBuffer()));
          await parser.end();
          controller.close();
        } catch (error) { controller.error(error); }
        finally { parser.free(); }
      }
    });
    return new Response(body,{status:response.status,headers:response.headers});
  }
}
