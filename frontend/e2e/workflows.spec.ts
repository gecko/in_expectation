import { expect, test, type Page } from '@playwright/test'

const admin = process.env.E2E_ADMIN_USER
const adminPassword = process.env.E2E_ADMIN_PASSWORD
if (!admin || !adminPassword) throw new Error('Set E2E_ADMIN_USER and E2E_ADMIN_PASSWORD for an isolated test instance.')
const secondary = `e2e-${Date.now()}`
const secondaryPassword = 'temporary-e2e-password'
const markdownWorkflow = `E2E markdown comment ${Date.now()}`

async function login(page: Page, username: string, password: string) {
  await page.goto('/')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

async function connect(page: Page, from: string, to: string, input: string) {
  const source = page.locator('.react-flow__node').filter({ hasText: from }).locator('.react-flow__handle.source')
  const target = page.locator('.react-flow__node').filter({ hasText: to }).locator(`.react-flow__handle.target[data-handleid="${input}"]`)
  await source.dragTo(target)
}

test.describe.serial('workflow application', () => {
  test('provides shared examples for step graphs and additional loop states', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByRole('button', { name: 'Workflows' }).click()
    const compound = page.locator('article').filter({ hasText: 'Example: Compound growth' })
    const contributions = page.locator('article').filter({ hasText: 'Example: Balance and growing contributions' })
    await expect(compound).toContainText('Owned by you')
    await expect(contributions).toContainText('Owned by you')

    await compound.getByRole('button', { name: 'Open' }).click()
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByRole('heading', { name: 'Distribution over time' })).toBeVisible()
    await expect(page.getByTestId('ridge-mean')).toHaveCount(11)
    await expect(page.getByTestId('ridge-median')).toHaveCount(11)
    await expect(page.locator('.ridge-value-tick')).toHaveCount(6)

    await page.getByRole('button', { name: 'Workflows' }).click()
    await contributions.getByRole('button', { name: 'Open' }).click()
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByRole('heading', { name: 'Distribution over time' })).toBeVisible()
    await page.locator('.results select').selectOption({ label: 'Contribution after 10 years' })
    await expect(page.getByTestId('ridge-mean')).toHaveCount(11)
    await page.getByRole('button', { name: 'Workflows' }).click()
  })

  test('exports and imports a workflow as a new private workflow', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByRole('button', { name: 'Workflows' }).click()
    const example = page.locator('article').filter({ hasText: 'Example: Compound growth' }).first()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      example.getByRole('button', { name: 'Export' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/\.json$/)
    const stream = await download.createReadStream()
    if (!stream) throw new Error('Workflow export did not produce a readable file.')
    const chunks: Buffer[] = []
    for await (const chunk of stream) chunks.push(Buffer.from(chunk))
    const contents = Buffer.concat(chunks)
    expect(JSON.parse(contents.toString('utf-8'))).toMatchObject({
      format: 'in-expectation/workflow',
      version: 1,
      workflow: { name: 'Example: Compound growth' },
    })

    const fileInput = page.locator('input[type="file"]')
    await fileInput.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
    await expect(page.getByRole('alert')).toContainText('not an In Expectation workflow file')
    await fileInput.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/json',
      buffer: contents,
    })
    await expect(page.getByRole('status')).toContainText('Imported "Example: Compound growth" as a private workflow.')

    const imported = page.locator('article').filter({ hasText: 'Example: Compound growth' }).first()
    await expect(imported).toContainText('Owned by you')
    await imported.getByRole('button', { name: 'Open' }).click()
    await expect(page.getByLabel('Workflow name')).toHaveValue('Example: Compound growth')
    await expect(page.getByLabel('Shared')).not.toBeChecked()
  })

  test('runs and saves the example as a shared workflow', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByLabel('Workflow name').fill('E2E shared model')
    await page.getByLabel('Shared').check()
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByRole('heading', { name: 'Final distribution' })).toBeVisible()
    await expect(page.getByText('1,000 samples')).toBeVisible()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Workflow saved')
    await page.getByRole('button', { name: 'Workflows' }).click()
    await expect(page.getByText('E2E shared model').first()).toBeVisible()
  })

  test('copies an editable workflow without changing the saved original', async ({ page }) => {
    await login(page, admin, adminPassword)
    const originalName = `E2E copy source ${Date.now()}`
    await page.getByLabel('Workflow name').fill(originalName)
    await page.getByLabel('Shared').check()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Workflow saved')
    await page.getByRole('button', { name: 'Make a copy' }).click()
    await expect(page.getByLabel('Workflow name')).toHaveValue(`${originalName} copy`)
    await expect(page.getByLabel('Shared')).not.toBeChecked()
    await page.getByLabel('Workflow name').fill(`${originalName} changed copy`)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Workflow saved')
    await page.getByRole('button', { name: 'Workflows' }).click()
    const original = page.locator('article').filter({ has: page.getByText(originalName, { exact: true }) })
    await expect(original).toContainText('Shared')
    await original.getByRole('button', { name: 'Open' }).click()
    await expect(page.getByLabel('Workflow name')).toHaveValue(originalName)
  })

  test('selects, moves and deletes multiple nodes with Shift and drag', async ({ page }) => {
    await login(page, admin, adminPassword)
    const pane = page.locator('.react-flow__pane')
    const bounds = await pane.boundingBox()
    if (!bounds) throw new Error('Canvas is not visible.')
    await page.keyboard.down('Shift')
    await page.mouse.move(bounds.x + 5, bounds.y + 5)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width - 5, bounds.y + bounds.height - 5, { steps: 10 })
    await page.mouse.up()
    await page.keyboard.up('Shift')
    const nodes = page.locator('.react-flow__node')
    await expect(nodes).toHaveCount(4)
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(4)

    const first = nodes.first()
    const second = nodes.nth(1)
    const firstBefore = await first.boundingBox()
    const secondBefore = await second.boundingBox()
    if (!firstBefore || !secondBefore) throw new Error('Selected nodes are not visible.')
    await page.mouse.move(firstBefore.x + firstBefore.width / 2, firstBefore.y + 15)
    await page.mouse.down()
    await page.mouse.move(firstBefore.x + firstBefore.width / 2 + 60, firstBefore.y + 45, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => (await second.boundingBox())?.x ?? 0).toBeGreaterThan(secondBefore.x + 20)
    await page.keyboard.press('Delete')
    await expect(nodes).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo delete' }).click()
    await expect(nodes).toHaveCount(4)
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByRole('heading', { name: 'Final distribution' })).toBeVisible()
  })

  test('restores a deleted time loop including its step graph and connections', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByRole('button', { name: '+ Time loop' }).click()
    await connect(page, 'Multiplier', 'Time loop', 'value')
    await connect(page, 'Time loop', 'Result', 'value')
    await page.locator('.react-flow__node').filter({ hasText: 'Time loop' }).click()
    await page.getByRole('button', { name: 'Open step graph' }).click()
    await page.getByRole('button', { name: '+ Iteration number' }).click()
    await connect(page, 'Iteration number', 'Next value', 'value')
    await page.getByRole('button', { name: 'Back to parent' }).click()
    await page.locator('.react-flow__node').filter({ hasText: 'Time loop' }).click()
    await page.keyboard.press('Delete')
    await expect(page.locator('.react-flow__node').filter({ hasText: 'Time loop' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo delete' }).click()
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.locator('.stat-grid > div').first()).toContainText('10')
    await page.locator('.react-flow__node').filter({ hasText: 'Time loop' }).click()
    await page.getByRole('button', { name: 'Open step graph' }).click()
    await expect(page.locator('.react-flow__node').filter({ hasText: 'Iteration number' })).toBeVisible()
  })

  test('creates a user and allows a private copy of a shared workflow', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByRole('button', { name: 'Users' }).click()
    await page.getByLabel('Username').fill(secondary)
    await page.getByLabel('Temporary password').fill(secondaryPassword)
    await page.getByRole('button', { name: 'Create user' }).click()
    await expect(page.getByText('User created.')).toBeVisible()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Think in possibilities.' })).toBeVisible()
    await page.getByLabel('Username').fill(secondary)
    await page.getByLabel('Password').fill(secondaryPassword)
    await expect(page.getByLabel('Username')).toHaveValue(secondary)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await page.getByRole('button', { name: 'Workflows' }).click()
    const shared = page.locator('article').filter({ hasText: 'E2E shared model' }).first()
    await shared.getByRole('button', { name: 'Open' }).click()
    await expect(page.getByText('View and run only', { exact: false })).toBeVisible()
    await page.getByRole('button', { name: 'Make a copy' }).click()
    await expect(page.getByRole('status')).toContainText('Workflow saved')
    await expect(page.getByLabel('Workflow name')).toHaveValue('E2E shared model copy')
    await expect(page.getByLabel('Shared')).not.toBeChecked()
  })

  test('uses the iteration number to update a loop state', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByRole('button', { name: '+ Time loop' }).click()
    await connect(page, 'Multiplier', 'Time loop', 'value')
    await connect(page, 'Time loop', 'Result', 'value')
    await page.locator('.react-flow__node').filter({ hasText: 'Time loop' }).click()
    const openStepGraph = page.getByRole('button', { name: 'Open step graph' })
    await expect(openStepGraph).toHaveAttribute('title', 'Open the graph that is evaluated once per time step.')
    await expect(page.getByRole('button', { name: 'Add state' })).toHaveAttribute(
      'title', 'Add a named state: connect its starting value outside the loop, then define how it changes each step.',
    )
    await openStepGraph.click()
    await page.getByRole('button', { name: '+ Iteration number' }).click()
    await connect(page, 'Iteration number', 'Next value', 'value')
    await page.getByRole('button', { name: 'Back to parent' }).click()
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByRole('heading', { name: 'Distribution over time' })).toBeVisible()
    await expect(page.getByLabel('Distribution over time')).toBeVisible()
    await expect(page.locator('.stat-grid > div').first()).toContainText('10')
    await page.getByLabel('Workflow name').fill('E2E time model')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Workflow saved')
  })

  test('explains the conditional inputs and selected-value output', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByRole('button', { name: '+ If / then / else' }).click()
    const conditional = page.locator('.react-flow__node').filter({ hasText: 'If / then / else' })
    await expect(conditional.locator('.node-port')).toHaveText(['condition', 'then value', 'else value'])
    await expect(conditional.locator('.node-output-label')).toHaveText('selected value')
    await conditional.click()
    await expect(page.getByText(
      'Outputs the then value when condition is nonzero; otherwise it outputs the else value.',
    )).toBeVisible()
  })

  test('renders and resizes a Markdown comment node, then preserves it when saved', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByRole('button', { name: '+ Comment' }).click()
    const comment = page.locator('.react-flow__node').filter({ hasText: 'Comment' })
    await page.getByLabel('Markdown').fill('## Year 6 maturity\n\n**80,000 EUR** will be paid.')
    await expect(comment.locator('.comment-body h2')).toHaveText('Year 6 maturity')
    await expect(comment.locator('.comment-body strong')).toHaveText('80,000 EUR')
    await comment.click()

    const original = await comment.boundingBox()
    if (!original) throw new Error('Comment node is not visible on the canvas.')
    const handle = comment.locator('.react-flow__resize-control.handle.bottom.right')
    await expect(handle).toBeVisible()
    const handleBox = await handle.boundingBox()
    if (!handleBox) throw new Error('Comment resize handle is not visible.')
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(handleBox.x + handleBox.width / 2 + 200, handleBox.y + handleBox.height / 2 + 120, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => (await comment.boundingBox())?.width ?? 0).toBeGreaterThan(original.width + 50)

    await page.getByLabel('Workflow name').fill(markdownWorkflow)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Workflow saved')
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByRole('heading', { name: 'Final distribution' })).toBeVisible()

    await page.getByRole('button', { name: 'Workflows' }).click()
    await page.locator('article').filter({ hasText: markdownWorkflow }).getByRole('button', { name: 'Open' }).click()
    const reopenedComment = page.locator('.react-flow__node').filter({ hasText: 'Comment' })
    await expect(reopenedComment.locator('.comment-body h2')).toHaveText('Year 6 maturity')
    await expect.poll(async () => (await reopenedComment.boundingBox())?.width ?? 0).toBeGreaterThan(original.width + 50)
  })

  test('uses a resizable background rectangle to group nodes without changing the model', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByRole('button', { name: '+ Rectangle' }).click()
    const rectangle = page.locator('.react-flow__node').filter({ hasText: 'Rectangle' })
    await expect(rectangle).toBeVisible()
    await expect(rectangle.locator('.react-flow__handle')).toHaveCount(0)
    const rectangleZIndex = await rectangle.evaluate((element) => Number(getComputedStyle(element).zIndex))
    const operationZIndex = await page.locator('.react-flow__node').filter({ hasText: 'Multiply' })
      .evaluate((element) => Number(getComputedStyle(element).zIndex))
    expect(rectangleZIndex).toBeLessThan(operationZIndex)

    await rectangle.locator('.node-title').click()
    await page.getByLabel('Label').fill('Retirement model')
    const original = await rectangle.boundingBox()
    if (!original) throw new Error('Rectangle annotation is not visible on the canvas.')
    const handle = rectangle.locator('.react-flow__resize-control.handle.bottom.right')
    await expect(handle).toBeVisible()
    const handleBox = await handle.boundingBox()
    if (!handleBox) throw new Error('Rectangle resize handle is not visible.')
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(handleBox.x + handleBox.width / 2 + 120, handleBox.y + handleBox.height / 2 + 80, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => (await rectangle.boundingBox())?.width ?? 0).toBeGreaterThan(original.width + 50)

    const rectangleWorkflow = `E2E rectangle ${Date.now()}`
    await page.getByLabel('Workflow name').fill(rectangleWorkflow)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Workflow saved')
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await expect(page.getByRole('heading', { name: 'Final distribution' })).toBeVisible()

    await page.getByRole('button', { name: 'Workflows' }).click()
    await page.locator('article').filter({ hasText: rectangleWorkflow }).getByRole('button', { name: 'Open' }).click()
    const reopenedRectangle = page.locator('.react-flow__node').filter({ hasText: 'Rectangle' })
    await expect(reopenedRectangle.locator('.node-title')).toHaveText('Retirement model')
    await expect.poll(async () => (await reopenedRectangle.boundingBox())?.width ?? 0).toBeGreaterThan(original.width + 50)
  })

  test('asks before discarding an unsaved workflow', async ({ page }) => {
    await login(page, admin, adminPassword)
    await page.getByLabel('Workflow name').fill('Unsaved work')
    await page.getByRole('button', { name: 'Workflows' }).click()
    page.once('dialog', (dialog) => void dialog.dismiss())
    await page.getByRole('button', { name: 'New workflow' }).click()
    await page.getByRole('button', { name: 'Editor' }).click()
    await expect(page.getByLabel('Workflow name')).toHaveValue('Unsaved work')
    await page.getByRole('button', { name: 'Workflows' }).click()
    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'New workflow' }).click()
    await expect(page.getByLabel('Workflow name')).toHaveValue('Untitled workflow')
  })

  test('does not display stale results if a model changes during a run', async ({ page }) => {
    await login(page, admin, adminPassword)
    let release = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    await page.route('**/api/simulate', async (route) => {
      await gate
      await route.continue()
    })
    await page.getByRole('button', { name: 'Run simulation' }).click()
    await page.getByLabel('Workflow name').fill('Changed during simulation')
    release()
    await expect(page.getByRole('status')).toContainText('model changed')
    await expect(page.getByRole('heading', { name: 'Final distribution' })).not.toBeVisible()
  })
})
