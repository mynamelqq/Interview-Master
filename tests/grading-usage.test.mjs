import {test} from "node:test";
import assert from "node:assert/strict";
import {gradingUsage} from "../lib/grading-usage.ts";
test("unpriced calls are unknown and unit prices use millions of tokens",()=>{
 const usage={prompt_tokens:3000,completion_tokens:1000};
 process.env.GRADING_INPUT_PRICE="";
 assert.equal(gradingUsage("demo",usage).cost_cny,null);
 process.env.GRADING_INPUT_PRICE="0.8";
 process.env.GRADING_OUTPUT_PRICE="2";
 assert.equal(gradingUsage("demo",usage).cost_cny,0.0044);
 assert.equal(gradingUsage("demo").cost_cny,null);
});
