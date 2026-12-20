const service = require('./event.service');
const { sanitizeBatch } = require('./event.validation');

const record = async (req, res, next) => {
  try {
    const events = sanitizeBatch(req.body, req.user.id);
    if (!events) return res.status(400).json({ message: 'Invalid event(s)' });
    await service.record(events);
    res.status(202).json({ recorded: events.length });
  } catch (e) { next(e); }
};
const stats = async (req, res, next) => { try { res.json(await service.stats()); } catch (e) { next(e); } };
const myAffinity = async (req, res, next) => { try { res.json(await service.affinity(req.user.id)); } catch (e) { next(e); } };

module.exports = { record, stats, myAffinity };
