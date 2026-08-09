import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(projectRoot, process.argv[2] || "dist");
const port = Number(process.argv[3] || 4173);
const types = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };

createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, `http://${request.headers.host}`).pathname);
  const requestedPath = path.resolve(root, `.${pathname === "/" ? "/popup.html" : pathname}`);
  if (!requestedPath.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const info = await stat(requestedPath);
    if (!info.isFile()) throw new Error("Not a file");
    response.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": types[path.extname(requestedPath)] || "application/octet-stream",
    });
    createReadStream(requestedPath).pipe(response);
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`Preview server: http://127.0.0.1:${port}`));
