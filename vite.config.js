import react from "@vitejs/plugin-react";
import { createReadStream } from "node:fs";

// Browser preview serves the same two catalogs without embedding a second
// copy of all the art in the Tauri executable. Desktop reads go through SQLite.
export default {
  plugins: [
    react(),
    {
      name: "preview-art",
      configurePreviewServer(server) {
        server.middlewares.use("/reference", (req, res, next) => {
          if (
            !/^\/(?:(?:dota|midway)\/(?:catalog\.json|(?:[\w-]+\/)?[\w-]+\.png)|renders\/\w+\.(?:png|webm))$/.test(
              req.url,
            )
          )
            return next();
          res.setHeader(
            "Content-Type",
            req.url.endsWith("json")
              ? "application/json"
              : req.url.endsWith("webm")
                ? "video/webm"
                : "image/png",
          );
          createReadStream("reference" + req.url)
            .on("error", () => {
              res.statusCode = 404;
              res.end();
            })
            .pipe(res);
        });
      },
    },
  ],
  server: { strictPort: true },
};
