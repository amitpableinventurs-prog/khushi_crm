const http = require('http');
const app = require('./app');
const { initializeSocket } = require('./socket');
const overtimeService = require('./services/overtime.service');
const port = process.env.PORT || 3000;

const server = http.createServer(app);

initializeSocket(server);

server.listen(port, () => {
    console.log(`Server is running on port ${port}`);
    // free loading/unloading time alerts (10 min left, overtime started)
    overtimeService.start();
});
