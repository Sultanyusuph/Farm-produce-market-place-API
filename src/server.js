const app = require('./app');
const config = require('./config');

app.listen(config.port, () => {
  console.log(`FabLab Booking API listening on http://localhost:${config.port}`);
});
