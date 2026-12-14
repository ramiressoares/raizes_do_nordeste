const service = require('../services/resource.service');

function controller(config) {
  return {
    list: async (req, res) => res.json(await service.list(config, req.user, req.query)),
    get: async (req, res) => res.json(await service.get(config, req.user, req.params.id)),
    create: async (req, res) => res.status(201).json(await service.create(config, req.body)),
    update: async (req, res) => res.json(await service.update(config, req.user, req.params.id, req.body)),
    remove: async (req, res) => { await service.remove(config, req.user, req.params.id); res.status(204).end(); }
  };
}

module.exports = { controller };
