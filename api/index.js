// Vercel serverless entry (বিকল্প হোস্টিং: Vercel Hobby ফ্রি)
const { app, ready } = require('../server');
module.exports = async (req, res) => { await ready; return app(req, res); };
