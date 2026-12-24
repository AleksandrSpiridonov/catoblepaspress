import http from "node:http"
import handler from "serve-handler"

const port = Number(process.env.PORT || 8097)
const server = http.createServer((req, res) => {
  res.setHeader("Cache-Control", "no-store")
  return handler(req, res, { public: "public-snow-preview", cleanUrls: true })
})
server.listen(port, "127.0.0.1", () => console.log(`Snow preview: http://127.0.0.1:${port}`))
