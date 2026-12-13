import type { DataState, User, ApiResult } from '../domain/types';
import { applyCommand, type Command } from '../domain/workflow';
export async function mockGateway(data:DataState,command:Command,actor:User):Promise<ApiResult<DataState>> {
  await new Promise(resolve=>setTimeout(resolve,180));
  try{return {ok:true,data:applyCommand(data,command,actor)};}
  catch(error){return {ok:false,error:{code:'VALIDATION',message:error instanceof Error?error.message:'保存失败，请重试'}};}
}
