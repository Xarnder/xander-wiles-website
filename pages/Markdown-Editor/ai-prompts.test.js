import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAiProviderRequest } from './ai-prompts.js';
import { plainListDepthFromIndent, splitMarkdownBlocks } from './markdown.js';

test('full preview includes numbered note, instruction, context, system prompt and model settings', () => {
    const body = { provider: 'gemini', task: 'revise', addOnly: true, instruction: 'Add a conclusion', markdown: '# Note\nOriginal', contextFiles: [{ name: 'Reference.md', markdown: 'Reference text' }] };
    const request = buildAiProviderRequest(body);
    const input = JSON.parse(request.input);
    assert.equal(input.instruction, body.instruction);
    assert.deepEqual(input.readOnlyNote, [{ line: 1, text: '# Note' }, { line: 2, text: 'Original' }]);
    assert.deepEqual(input.contextFiles, body.contextFiles);
    assert.match(request.system_instruction, /ONLY new text/);
    assert.match(request.system_instruction, /special date tags/);
    assert.equal(request.store, false);
    assert.deepEqual(request.generation_config, { thinking_level: 'minimal' });
});

test('nested bullet preference defaults on for both providers and all tasks, and can be disabled independently', () => {
    for (const provider of ['gemini', 'openai']) {
        for (const [task, addOnly] of [['revise', true], ['revise', false], ['edit', false], ['expand', false], ['header', false], ['summarize', false], ['context', false]]) {
            const body = { provider, task, addOnly, markdown: 'Original note', instruction: 'Add useful details', selection: 'Original', contextFiles: [] };
            const enabled = buildAiProviderRequest(body);
            const disabled = buildAiProviderRequest({ ...body, nestedBullets: false });
            const on = enabled.instructions || enabled.system_instruction;
            const off = disabled.instructions || disabled.system_instruction;
            assert.match(on, /single master bullet/);
            assert.match(on, /Apply this only to new content/);
            assert.match(on, /explicit user instruction requiring another format/);
            assert.doesNotMatch(off, /single master bullet|Markdown example/);
            assert.match(off, /no blank lines or extra gaps/);
            assert.match(off, /Include our special date tags/);
            assert.equal(enabled.input, disabled.input, 'format preference must not change original input');
            if (addOnly) {
                assert.match(on, /keep the required JSON object/);
                assert.match(on, /inside additions\[\]\.text/);
                assert.match(on, /never rewrite an existing line/);
                assert.deepEqual(JSON.parse(enabled.input).readOnlyNote, [{ line: 1, text: 'Original note' }]);
            }
            if (task === 'header') assert.match(on, /one H1.*one summary paragraph/);
        }
    }
});

test('nested Markdown examples use a single parent, valid indents, and respect the date preference', () => {
    for (const includeDateTags of [false, true]) {
        const request = buildAiProviderRequest({ task: 'revise', addOnly: true, includeDateTags, compactBullets: false });
        const prompt = request.system_instruction;
        assert.doesNotMatch(prompt, /no blank lines or extra gaps/);
        const examples = [...prompt.matchAll(/Markdown example[^\n]*:\n((?:[ ]*- [^\n]+\n?)+)/g)].map(match => match[1]);
        assert.equal(examples.length, 2);
        assert.deepEqual(examples.map(example => {
            if (includeDateTags) assert.match(example, /\{\{date:\d{4}-\d{2}-\d{2}\}\}/);
            else assert.doesNotMatch(example, /\{\{date:/);
            const list = splitMarkdownBlocks(example).find(block => block.type === 'plainlist');
            return list.items.map(item => plainListDepthFromIndent(item.indent));
        }), [[0, 1, 1], [0, 1, 2, 1]]);
    }
});

test('Explain this better defaults on, preserves the original instruction and can be disabled independently', () => {
    for (const provider of ['gemini', 'openai']) {
        for (const [task, addOnly] of [['revise', true], ['revise', false], ['expand', false], ['header', false], ['summarize', false], ['context', false]]) {
            const body = { provider, task, addOnly, instruction: 'A tree that can walk around on two legs', markdown: 'Original note', selection: 'Original note' };
            const enabled = buildAiProviderRequest(body);
            const disabled = buildAiProviderRequest({ ...body, explainBetter: false });
            const on = enabled.instructions || enabled.system_instruction;
            const off = disabled.instructions || disabled.system_instruction;
            assert.match(on, /Explain this better:/);
            assert.match(on, /Do not simply copy the input/);
            assert.match(on, /Developed meaning example:.*fictional tree/);
            assert.match(on, /Follow explicit requests to keep exact wording/);
            assert.match(on, /preserve the required JSON response/);
            assert.doesNotMatch(off, /Explain this better:|Developed meaning example/);
            assert.match(off, /single master bullet/);
            assert.match(off, /no blank lines or extra gaps/);
            assert.match(off, /Include our special date tags/);
            assert.equal(enabled.input, disabled.input, 'send the original message intact; development is an instruction to the provider');
            const explainOnly = buildAiProviderRequest({ ...body, nestedBullets: false, compactBullets: false, includeDateTags: false });
            const prompt = explainOnly.instructions || explainOnly.system_instruction;
            assert.match(prompt, /Explain this better:/);
            assert.doesNotMatch(prompt, /single master bullet|no blank lines or extra gaps|Include our special date tags/);
        }
    }
});

test('OpenAI preview respects independent preference toggles and uses provider field names', () => {
    const request = buildAiProviderRequest({ provider: 'openai', task: 'header', markdown: 'Original', instruction: 'New title', compactBullets: false, includeDateTags: false });
    assert.equal(request.model, 'gpt-4.1-mini');
    assert.match(request.instructions, /Do not add new date tags/);
    assert.doesNotMatch(request.instructions, /no blank lines or extra gaps/);
    assert.doesNotMatch(request.input, /one \{\{date/);
    assert.match(request.input, /Original/);
    assert.match(request.input, /New title/);
    assert.equal(request.system_instruction, undefined);
});

test('both providers receive the exact gap only for targeted Add only requests', () => {
    for (const provider of ['gemini', 'openai']) {
        const prompt = options => {
            const request = buildAiProviderRequest({ provider, task: 'revise', markdown: 'A', ...options });
            return request.instructions || request.system_instruction;
        };
        assert.match(prompt({ addOnly: true, afterLine: 0 }), /Use afterLine 0 for every addition/);
        assert.match(prompt({ addOnly: true, afterLine: 1 }), /Use afterLine 1 for every addition/);
        assert.doesNotMatch(prompt({ addOnly: true }), /fixed the insertion position/);
        assert.doesNotMatch(prompt({ addOnly: false, afterLine: 1 }), /fixed the insertion position/);
    }
});
