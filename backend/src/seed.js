import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { initDb, sequelize, User } from './db.js';
import { createRequestService } from './services/requestService.js';
import { CATEGORIES } from './validators.js';

export const SEED_PASSWORD = 'Password123!';
const TOTAL_REQUESTS = 240;

export async function seed({ total = TOTAL_REQUESTS, log = console.log } = {}) {
  await initDb({ force: true });
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, config.bcryptRounds); 
  const mk = (email, fullName, role, reviewerStage = null) =>
    User.create({ email, fullName, role, reviewerStage, passwordHash });

  const admin = await mk('admin@example.test', 'Ana Admin', 'ADMIN');
  const reviewers = {
    1: [await mk('reviewer1a@example.test', 'Radu Stage1', 'REVIEWER', 1), await mk('reviewer1b@example.test', 'Raluca Stage1', 'REVIEWER', 1)],
    2: [await mk('reviewer2a@example.test', 'Rares Stage2', 'REVIEWER', 2), await mk('reviewer2b@example.test', 'Roxana Stage2', 'REVIEWER', 2)],
  };
  const applicants = [];
  for (let i = 1; i <= 20; i++) applicants.push(await mk(`applicant${i}@example.test`, `Applicant Number${i}`, 'APPLICANT'));

  const service = createRequestService({
    complianceClient: { verify: async ({ registryCode }) => ({ valid: !registryCode.endsWith('000'), checkedAt: new Date().toISOString() }) },
  });
  const pick = (list, i) => list[i % list.length];
  const assign = (stage, i, id) => service.assignReviewer(admin, id, { reviewerId: pick(reviewers[stage], i).id });
  const decide = (stage, i, id, decision, reason) => service.decide(pick(reviewers[stage], i), id, { decision, reason });

  for (let i = 0; i < total; i++) {
    const applicant = pick(applicants, i);
    const holdCode = i % 50 === 8; 
    const created = await service.create(applicant, {
      title: `Synthetic request #${i + 1}`,
      description: `Synthetic compliance request number ${i + 1} used for load and audit demonstrations.`,
      category: pick(CATEGORIES, i),
      registryCode: holdCode ? `RO${String(i).padStart(4, '0')}000` : `RO${20000000 + i * 13}`,
    });
    const id = created.id;
    if (i % 3 === 0) await service.addAttachment(applicant, id, { fileName: `evidence-${i + 1}.pdf`, mimeType: 'application/pdf', sizeBytes: 20000 + i });

    switch (i % 10) {
      case 0: case 1: break; 
      case 2: await service.submit(applicant, id); break; 
      case 3: await service.submit(applicant, id); await assign(1, i, id); break; 
      case 4: 
        await service.submit(applicant, id); await assign(1, i, id);
        await decide(1, i, id, 'REQUEST_INFO', 'Please attach the latest registration certificate.');
        break;
      case 5: 
        await service.submit(applicant, id); await assign(1, i, id);
        await decide(1, i, id, 'REQUEST_INFO', 'Registration code and description are inconsistent.');
        await service.update(applicant, id, { description: `Clarified description for synthetic request ${i + 1}, with supporting details.` });
        await service.submit(applicant, id);
        break;
      case 6: 
        await service.submit(applicant, id); await assign(1, i, id); await decide(1, i, id, 'APPROVE');
        await assign(2, i, id);
        break;
      case 7: 
        await service.submit(applicant, id); await assign(1, i, id); await decide(1, i, id, 'APPROVE');
        break;
      case 8: 
        await service.submit(applicant, id); await assign(1, i, id); await decide(1, i, id, 'APPROVE');
        await assign(2, i, id);
        try { await decide(2, i, id, 'APPROVE'); } catch (e) { if (e.code !== 'COMPLIANCE_HOLD') throw e; }
        break;
      case 9: 
        await service.submit(applicant, id); await assign(1, i, id);
        if (i % 20 === 9) await decide(1, i, id, 'REJECT', 'The application does not meet formal requirements.');
        else {
          await decide(1, i, id, 'APPROVE'); await assign(2, i, id);
          await decide(2, i, id, 'REJECT', 'Substantive compliance criteria are not met.');
        }
        break;
    }
    if ((i + 1) % 60 === 0) log(`  seeded ${i + 1}/${total} requests`);
  }
  return { users: 1 + 4 + applicants.length, requests: total };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await seed();
  console.log(`Seed complete: ${result.users} users, ${result.requests} requests. All passwords: ${SEED_PASSWORD}`);
  await sequelize.close();
}