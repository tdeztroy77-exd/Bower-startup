const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  'https://kgxyhvzimgybgpuvbcry.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtneHlodnppbmd5YmdwdXZiY3J5Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NDQ5ODY2MSwiZXhwIjoyMTEwMDc0NjYxfQ.DnpZR40Av2O_-oroO1QTJq8R9pGwJwjlQhJlBshrHTo'
);

async function main() {
  // Insert expense
  const { data: expense, error: expenseError } = await supabase
    .from('expenses')
    .insert([{
      user_id: 'd5ab70a2-a6e3-4daf-a2b6-356c332eb80f',
      property_id: 'a4244460-81f7-418a-8ec3-f14bbcb2bac8',
      category: 'Maintenance',
      amount: 3500,
      description: 'Plumbing repairs for leaking bathroom pipe',
      expense_date: '2026-12-21',
      vendor: 'AquaFix Plumbing Ltd',
      notes: 'Emergency repair for Kilimani Gardens unit 4B bathroom',
      is_recurring: false,
    }])
    .select()
    .single();
  
  if (expenseError) {
    console.error('Expense error:', expenseError);
  } else {
    console.log('Expense created:', expense.id);
  }

  // Insert payment for James Mwangi
  const { data: payment, error: paymentError } = await supabase
    .from('payments')
    .insert([{
      user_id: 'd5ab70a2-a6e3-4daf-a2b6-356c332eb80f',
      tenant_id: '05dd182d-1f05-4bce-a625-585c6aad1b26',
      property_id: 'a4244460-81f7-418a-8ec3-f14bbcb2bac8',
      amount: 45000,
      due_date: '2026-12-01',
      status: 'Paid',
      payment_method: 'M-Pesa',
    }])
    .select()
    .single();
  
  if (paymentError) {
    console.error('Payment error:', paymentError);
  } else {
    console.log('Payment created:', payment.id);
  }
}

main();