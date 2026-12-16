const { crudRouter } = require('../lib/crud');
const { z } = require('../lib/schemas');

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().max(20000).optional(),
});

module.exports = crudRouter({
  table: 'notes',
  createSchema,
  updateSchema: createSchema.partial(),
  columns: ['title', 'body'],
  order: 'updated_at DESC, id DESC',
  filters(q) {
    if (!q.q) return { where: [], params: [] };
    const like = `%${String(q.q).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
    return { where: ["(title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')"], params: [like, like] };
  },
});
