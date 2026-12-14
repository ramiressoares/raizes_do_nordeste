const { Router } = require('express');
const { resources } = require('../config/resources');
const { controller } = require('../controllers/resource.controller');
const { authorize } = require('../middlewares/auth');

const router = Router();
for (const [path, config] of Object.entries(resources)) {
  const handlers = controller(config);
  router.get(`/${path}`, authorize(...config.read), handlers.list);
  router.get(`/${path}/:id`, authorize(...config.read), handlers.get);
  router.post(`/${path}`, authorize(...config.write), handlers.create);
  router.patch(`/${path}/:id`, authorize(...config.write), handlers.update);
  router.delete(`/${path}/:id`, authorize(...config.remove), handlers.remove);
}

module.exports = router;
