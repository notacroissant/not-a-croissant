import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
function replace(path, from, to) {
  const text = fs.readFileSync(path, 'utf8');
  if (text.split(from).length !== 2) throw new Error('Nonunique patch anchor in ' + path);
  fs.writeFileSync(path, text.replace(from, to));
}
const test = 'src/lib/__tests__/adminOrderWorkspace.test.tsx';
fs.appendFileSync(test, `

it('never duplicates customer links across live updates, address proposals and task tabs', async () => {
  const warnings = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await open();
    for (let update = 0; update < 8; update++) {
      await data({ ...sample, userId: 'manual', source: 'manual',
        manualCustomerDetailsAt: update % 2 ? 123 : null,
        manualCustomerAddressPending: update % 2 ? { line1: '10 Submitted St', line2: null, city: 'New York', zip: '10001', instructions: null } : null,
        paymentStatus: update > 4 ? 'paid' : 'pending', totalCents: 3000 + update * 100,
      });
      expect(document.querySelectorAll('[aria-label="Enlace del pedido para el cliente"]')).toHaveLength(1);
      expect([...document.querySelectorAll('button')].filter(b => b.textContent === 'Copiar enlace')).toHaveLength(1);
      expect([...document.querySelectorAll('button')].filter(b => b.textContent === 'Enviar enlace')).toHaveLength(1);
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Cliente de prueba');
      await act(async () => tab(update % 2 ? 'Notas y avisos' : 'Pedido y entrega').click());
    }
    expect(warnings.mock.calls.filter(args => args.map(String).join(' ').includes('same key'))).toHaveLength(0);
  } finally { warnings.mockRestore(); }
});
`);
// Demonstrate that the new regression catches the shipped duplicate-key bug.
const before = spawnSync('npx', ['vitest', 'run', test, '-t', 'never duplicates customer links'], { encoding: 'utf8' });
if (before.status === 0) throw new Error('Expected regression to detect the original duplicate keys');
const output = before.stdout + before.stderr;
if (!output.includes('never duplicates customer links') || !output.includes('AssertionError')) throw new Error('Unexpected pre-fix test failure: ' + output.slice(-1800));
console.log('PRE_FIX_REGRESSION_REPRODUCED\n' + output.slice(-2400));
const body = 'src/components/admin/OrderWorkspaceBody.tsx';
replace(body, '<ManualOrderCustomerLink key={o.id} order={o} />', '<ManualOrderCustomerLink key={`customer-link:${o.id}`} order={o} />');
replace(body, '<ManualOrderAddressReview key={o.id} order={o} />', '<ManualOrderAddressReview key={`address-review:${o.id}`} order={o} />');
const share = 'src/components/admin/ManualOrderCustomerLink.tsx';
replace(share, '  if (order.userId === "manual" && (order.cancelledAt || order.paymentStatus === "refunded")) return null;\n', '');
replace(share, 'Aquí puedes completar tus datos y subir el comprobante, si corresponde.', 'Aquí puedes ver los detalles, el estado, la entrega y el pago de tu pedido.');
replace(share, 'Complete your details and upload your receipt here, when applicable.', 'See your order details, progress, delivery and payment status here.');
replace(share, 'Abre este mismo pedido, no uno nuevo. Compártelo solo con su cliente.', 'Comparte los detalles y el estado de este pedido con su cliente.');
replace(share, 'Enlace privado válido durante 14 días. Permite completar datos y adjuntar el comprobante cuando corresponda.', 'Enlace privado de seguimiento válido durante 14 días. Los datos y el comprobante se pueden completar cuando corresponda.');
const oldTest = 'src/lib/__tests__/manualOrderLink.emulator.test.ts';
replace(oldTest, 'expires links and rejects completed or changed orders', 'expires stale links and can issue read-only access to refunded orders');
replace(oldTest, 'expect((await admin.POST(post({ orderId: id }, "Bearer admin"))).status).toBe(409);', 'expect((await admin.POST(post({ orderId: id }, "Bearer admin"))).status).toBe(200);');
console.log('Prepared targeted source changes; no branch or customer data changed.');
